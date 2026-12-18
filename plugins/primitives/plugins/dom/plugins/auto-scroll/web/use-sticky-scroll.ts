import { LEGACY_IDS } from "@plugins/framework/plugins/product-name/core";
import {
  createElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { z } from "zod";
import {
  defineStore,
  useStore,
} from "@plugins/primitives/plugins/dom/plugins/web-storage/web";
import { useLatestRef } from "@plugins/primitives/plugins/latest-ref/web";
import { useInView } from "@plugins/primitives/plugins/dom/plugins/in-view/web";
import { BottomSentinel } from "./internal/bottom-sentinel";
import { findViewAnchor } from "./internal/view-anchor";
import { markFollows, markKept, followerMoved } from "./scroller-marks";
import { ownerOfScroller, type FollowHandle } from "./scroll-owner";
import {
  resolveRestore,
  sentinelObserverOptions,
  type PersistedMode,
} from "./internal/sticky-persist";
import type { FollowMode } from "./internal/scroll-owner-machine";

/** Opt-in restoration of the reading position across reloads and remounts. */
export interface StickyScrollPersist {
  /**
   * Storage key. Must identify the *surface instance*, not just the entity —
   * two panes can be open on the same conversation, and they are allowed to be
   * scrolled to different places.
   */
  key: string;
  /**
   * Attribute stamped on candidate anchor rows, e.g. `"data-event-key"`.
   *
   * Its value must be **content identity**, never a list position. A positional
   * key silently re-points at a different row whenever anything filters,
   * prepends to or compacts the list.
   */
  anchorAttr: string;
  /**
   * Candidates inside an element carrying this attribute are saved only when
   * nothing else is on screen — content pinned with `position: sticky` (a
   * transcript's turn header) stays on screen through its whole section, so
   * saving it would restore to the section's start, not the row being read.
   */
  weakAttr?: string;
}

export interface UseStickyScrollOptions {
  /** Distance from the bottom (px) still counted as "at the bottom". */
  threshold?: number;
  /**
   * Changing this re-asserts following — an explicit "the user just acted"
   * (they sent a turn), never an ambient state change. Do not wire it to
   * something like "an agent started working": a background agent resuming must
   * not yank a reading user to the bottom.
   */
  followKey?: number | string | boolean;
  persist?: StickyScrollPersist;
}

export interface StickyScrollHandle {
  /** Attach to the scrolling viewport: a `<Scroll>` (owned by the scroll owner). */
  scrollRef: React.RefObject<HTMLDivElement | null>;
  /**
   * Render as the **last child** of that viewport. Misplacing it throws at
   * mount rather than silently degrading to "never follows".
   */
  bottomSentinel: ReactElement;
  /** True while the surface is chasing the bottom. */
  isFollowing: boolean;
  /** Jump to the bottom and resume following. */
  jumpToBottom: () => void;
}

const DEFAULT_THRESHOLD = 50;

/**
 * Every surface's saved reading position, one entry per `persist.key`. 30 days,
 * matching `pane-restore`. A cache: the oldest positions go first when full.
 */
const positionStore = defineStore<PersistedMode>({
  owner: "auto-scroll.positions",
  label: "Scroll positions",
  area: "local",
  cap: "256 KB",
  ttl: 30 * 24 * 60 * 60 * 1000,
  whenFull: "evict-oldest",
  schema: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("following") }),
    z.object({
      kind: z.literal("anchored"),
      key: z.string(),
      offset: z.number().optional(),
    }),
  ]),
  // Written before the primitive as `<prefix>:draft:<persistKey>:<tab>`.
  // Positions are not worth carrying over: the old entries are only deleted.
  legacy: {
    match: (k) =>
      k.startsWith(
        `${LEGACY_IDS.browserKeyPrefix}:draft:conversation-scroll:`,
      ) ||
      k.startsWith(`${LEGACY_IDS.browserKeyPrefix}:draft:subagent-scroll:`),
  },
});
const PERSIST_DEBOUNCE_MS = 150;

/**
 * Stick-to-bottom streaming: the scroll owner's END mode
 * (`scrollOwnerOf(el).follow()`), on an owned `<Scroll>`.
 *
 * You are following until YOU scroll away — reader input or a navigation you
 * asked for, settling away from the bottom; the owner decides that
 * (`internal/scroll-owner-machine.ts`, its `follow` / `reader-scroll` /
 * `settle` rules). Everything else — content settling, reflow, new messages,
 * the browser clamping or anchoring, a `focus()` — only carries out that
 * standing intent: the owner's reconcile writes the end while following, and
 * keeps the row on screen (an anchor) while parked. This hook is wiring: the
 * bottom sentinel (one more trigger for the owner's reconcile), the
 * following flag, `followKey`, the persisted reading position and the
 * scroller's follower marks.
 */
export function useStickyScroll(
  opts: UseStickyScrollOptions = {},
): StickyScrollHandle {
  const { threshold = DEFAULT_THRESHOLD, followKey, persist } = opts;
  const positions = useStore(positionStore);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  // The sentinel node lands in state (a callback ref): the effects that need
  // it depend on it, and `react-hooks/refs` refuses a ref-shaped value
  // passed to a component during render.
  const [sentinelEl, setSentinelEl] = useState<HTMLDivElement | null>(null);

  const [isFollowing, setIsFollowing] = useState(true);
  /** The owner's follow mode now (a ref: read by the marks and persist). */
  const modeRef = useRef<FollowMode>("following");
  const handleRef = useRef<FollowHandle | null>(null);

  const persistRef = useLatestRef(persist);
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const persistNow = useCallback(() => {
    const cfg = persistRef.current;
    if (!cfg) return;
    if (modeRef.current === "following") {
      positions.write(cfg.key, { kind: "following" });
      return;
    }
    const el = scrollRef.current;
    if (!el) return;
    // The row being read — resolved lazily, here, never per scroll event.
    const viewTop = el.getBoundingClientRect().top;
    const anchor = findViewAnchor(el, viewTop, cfg.anchorAttr, cfg.weakAttr);
    // Parked with nothing identifiable on screen (an empty or unanchored list):
    // leave whatever was stored alone rather than overwriting it with a guess.
    if (anchor === null) return;
    positions.write(cfg.key, {
      kind: "anchored",
      key: anchor.name,
      offset: anchor.top - viewTop,
    });
  }, [positions]);

  const schedulePersist = useCallback(() => {
    if (!persistRef.current) return;
    if (persistTimerRef.current !== null) clearTimeout(persistTimerRef.current);
    // Trailing-edge debounce: a mode change can come at scroll frequency.
    persistTimerRef.current = setTimeout(() => {
      persistTimerRef.current = null;
      persistNow();
    }, PERSIST_DEBOUNCE_MS);
  }, [persistNow]);

  // ---- mount: assert placement, follow, restore ---------------------------
  const thresholdRef = useLatestRef(threshold);
  const schedulePersistRef = useLatestRef(schedulePersist);
  /** The persisted position is put back once per mount, not per effect run. */
  const restoredRef = useRef(false);
  useLayoutEffect(() => {
    if (!sentinelEl) return;
    const el = scrollRef.current;
    // Fail loudly: a forgotten or misplaced sentinel would otherwise present
    // as "this surface just never follows".
    if (!el)
      throw new Error(
        "useStickyScroll: scrollRef must be attached to the scroll container. " +
          "Render {bottomSentinel} as the last child of that same element.",
      );
    if (sentinelEl.parentElement !== el || sentinelEl !== el.lastElementChild)
      throw new Error(
        "useStickyScroll: bottomSentinel must be the LAST child of the scroll " +
          "container. Anything rendered after it would sit below the bottom marker, " +
          "so the surface would stop following short of the true end.",
      );
    // The owner is attached by now: its marker is inside the scroller, and a
    // child's layout effect runs before this one.
    const owner = ownerOfScroller(el);
    if (owner === undefined)
      throw new Error(
        "useStickyScroll: the scroller must be owned by the scroll owner — render it as a `<Scroll>` not declared `unowned` (the follower is the owner's end mode).",
      );
    const onMode = (mode: FollowMode) => {
      const moved = modeRef.current !== mode;
      modeRef.current = mode;
      setIsFollowing(mode === "following");
      // The scroller's reload keep saves an offset only while parked.
      if (moved) followerMoved(el);
      schedulePersistRef.current();
    };
    // Starts at the end — or parked, joining a reload restore the
    // scroller's keep holds (a follower that does not persist leaves the
    // reader's place across a reload to the keep). Run again (the scroller
    // hidden and shown, StrictMode), a parked follower stays where it is.
    const handle = owner.follow({
      threshold: thresholdRef.current,
      onMode,
      at:
        restoredRef.current && modeRef.current !== "following" ? "here" : "end",
    });
    handleRef.current = handle;

    const cfg = persistRef.current;
    if (cfg && !restoredRef.current) {
      // A persisting follower keeps the row being read itself.
      const read = positions.read(cfg.key);
      const saved = read.kind === "value" ? read.value : null;
      const outcome = resolveRestore(saved, (key) =>
        el.querySelector<HTMLElement>(
          `[${cfg.anchorAttr}="${CSS.escape(key)}"]`,
        ),
      );
      if (outcome.kind === "anchored") {
        // The row's top back where it was on screen (pinned headers
        // included): the owner holds it there as content settles above.
        owner.restoreRow(outcome.el, outcome.offset ?? 0);
      } else {
        // The row this named is gone (filter set changed, transcript
        // compacted, a key-scheme change): drop the stale record so it
        // cannot keep failing, and follow.
        if (outcome.kind === "missing") positions.remove(cfg.key);
        handle.jump();
      }
    }
    restoredRef.current = true;
    return () => {
      handle.stop();
      if (handleRef.current === handle) handleRef.current = null;
    };
    // Once per sentinel (a mount): the pane remounts per conversation.
  }, [sentinelEl, positions, persistRef, thresholdRef, schedulePersistRef]);

  // ---- marks: a follower, kept when it persists ---------------------------
  // What the dev loss detector reads, and the scroller's reload keep: it
  // stands down for a persisting follower, and keeps a parked reader's
  // offset for one that does not.
  const persistKey = persist?.key;
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !sentinelEl) return;
    const unfollow = markFollows(el, {
      persists: persistKey !== undefined,
      stance: () => {
        const mode = modeRef.current;
        return mode === "anchored" ? "parked" : mode;
      },
    });
    const unkeep =
      persistKey === undefined ? null : markKept(el, `sticky:${persistKey}`);
    return () => {
      unfollow();
      unkeep?.();
    };
  }, [sentinelEl, persistKey]);

  // ---- the sentinel: one more look for the owner --------------------------
  // The bottom leaving its margin is content the owner's other triggers may
  // not have seen grow; it only queues a reconcile, which writes the end
  // while following and nothing otherwise (sign-asymmetric: a taller reflow
  // can only make the bottom LESS visible, and it decides nothing).
  useInView(
    () => (scrollRef.current && sentinelEl ? sentinelEl : null),
    () => {
      const el = scrollRef.current;
      if (el) ownerOfScroller(el)?.queue();
    },
    {
      root: scrollRef,
      ...sentinelObserverOptions(threshold),
      deps: [sentinelEl, threshold],
    },
  );

  // ---- explicit re-assertions ---------------------------------------------
  // Compared with the value last seen, never a first-run flag: an effect
  // run again with the same key (an <Activity> shown again, StrictMode)
  // is no act of the user's, and must not jump a parked reader.
  const followKeySeenRef = useRef(followKey);
  useEffect(() => {
    if (Object.is(followKeySeenRef.current, followKey)) return;
    followKeySeenRef.current = followKey;
    handleRef.current?.jump();
  }, [followKey]);

  // Instant: the owner writes the end in its next reconcile.
  const jumpToBottom = useCallback(() => handleRef.current?.jump(), []);

  // ---- flush on unmount ----------------------------------------------------
  useEffect(() => {
    return () => {
      if (persistTimerRef.current !== null) {
        clearTimeout(persistTimerRef.current);
        persistTimerRef.current = null;
      }
      persistNow();
    };
  }, [persistNow]);

  const bottomSentinel = useMemo(
    () => createElement(BottomSentinel, { attach: setSentinelEl }),
    [],
  );

  return { scrollRef, bottomSentinel, isFollowing, jumpToBottom };
}
