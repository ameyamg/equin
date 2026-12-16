import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { ownerOfScroller } from "./scroll-owner";
import { z } from "zod";
import {
  defineStore,
  useStore,
} from "@plugins/primitives/plugins/dom/plugins/web-storage/web";
import { listenForNavigation } from "./announce-navigation";
import { listenForReaderInput } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/plugins/reader-input/web";
import { useScrollRevival } from "./scroll-revival";
import { generatesBox } from "@plugins/primitives/plugins/dom/plugins/box-presence/web";
import { watchMutations } from "@plugins/primitives/plugins/dom/plugins/after-layout/web";
import {
  beginReloadRestore,
  claimKeptKey,
  claimSharedKey,
  markKept,
  markKeptUnowned,
  watchFollower,
  type FollowerMark,
} from "./scroller-marks";

/**
 * How many live scrollers may carry one key. `one` (a name written for one
 * scroller): a second throws at its attach. `many` (a key shared by design, a
 * call site's — `<Scroll>`'s default keep): it keeps while one live scroller
 * carries it, nothing while a second does, and again once one is left
 * (`claimSharedKey`).
 */
export type KeptInstances = "one" | "many";

/**
 * This document. An offset saved under another one was saved before a reload
 * (or before the tab was restored); one saved under this one is an in-app
 * revisit, which opens at the top the way following a link does — unless the
 * scroller mounts in a revived subtree (`ScrollRevival`: an unloaded in-app tab
 * mounted again), which is a restoration like a reload.
 */
const DOCUMENT_ID = crypto.randomUUID();

/**
 * Every kept scroller's last offset, one entry per key. Session storage: the
 * browser keeps it across a reload of the tab and drops it with the tab.
 */
const offsetStore = defineStore<{ top: number; doc: string }>({
  owner: "auto-scroll.reload-offsets",
  label: "Scroll positions across reload",
  area: "session",
  cap: "64 KB",
  ttl: 7 * 24 * 60 * 60 * 1000,
  whenFull: "evict-oldest",
  schema: z.object({ top: z.number(), doc: z.string() }),
});

const SAVE_DEBOUNCE_MS = 150;

/** Switch the browser's scroll anchoring on `scroller` (`"none"` stands it down). */
function setAnchoring(scroller: HTMLElement, value: string): void {
  scroller.style.overflowAnchor = value;
}

/**
 * Keep a scroller's offset across a reload of the page: the browser's own
 * scroll restoration only knows the document's scroller, never an inner one,
 * and it gives up before async content has arrived anyway.
 *
 * Returns a callback ref for the scroller. `key` names what it shows, stable
 * across a reload (`undefined` keeps nothing). The offset is saved as the
 * reader scrolls (trailing debounce) and when the page hides; after a reload
 * it is put back as content arrives — every DOM change under the scroller
 * re-applies it (clamped, so a windowed list reaching its end loads
 * the next page and the restore carries on), with the browser's scroll
 * anchoring off, until the reader takes over (reader input as `reader-input`
 * defines it, or an announced navigation). A restore is a compensation, not a
 * navigation: it announces nothing.
 *
 * On a scroller the scroll owner owns, the owner is the one writer: this keep
 * hands it the saved offset (`restore`, its offset mode — held as content
 * arrives, the browser's anchoring off, until the reader takes over) and only
 * saves. The owner attaches first (it is rendered inside the scroller).
 *
 * On a stick-to-bottom follower's scroller (`useStickyScroll`) the follower
 * decides. One that persists keeps the reader's place itself: this keep stands
 * down for good. One that does not leaves the reload to this keep, which saves
 * the offset only while the follower is parked (following, it saves nothing:
 * the reload opens at the bottom, following) — so after a reload the follower
 * starts parked where the reader left it (`joinReloadRestore`), and the
 * restore ends as soon as the follower follows again.
 */
export function useScrollAcrossReload(
  key: string | undefined,
  instances: KeptInstances = "one",
): (el: HTMLElement | null) => void {
  const store = useStore(offsetStore);
  const revival = useScrollRevival();
  const [el, setEl] = useState<HTMLElement | null>(null);
  const ref = useCallback((node: HTMLElement | null) => setEl(node), []);
  // A shared key (`many`): whether this scroller is its only live carrier,
  // so keeps under it. The carrying outlives the keeping (first effect); the
  // keeping follows it (second effect, in the same commit at attach — a
  // follower's mount restore counts on the keep being attached by then — and
  // again on each `turn`, bumped when the answer changes later).
  const aloneRef = useRef(false);
  const [turn, setTurn] = useState(0);
  // How the keeping stops at once when another carrier comes.
  const yieldKeyRef = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    if (!el || key === undefined || instances === "one") return;
    const claim = claimSharedKey(el, key, (now) => {
      aloneRef.current = now;
      if (now) setTurn((n) => n + 1);
      else yieldKeyRef.current?.();
    });
    aloneRef.current = claim.keeps;
    // Rendered more than once at a time: no instance can be told apart, and
    // what was kept under the key describes none of them.
    if (!claim.keeps) store.remove(key);
    return () => {
      claim.release();
      aloneRef.current = false;
    };
  }, [el, key, instances, store]);

  useLayoutEffect(() => {
    if (!el || key === undefined) return;
    if (instances === "many" && !aloneRef.current) return;
    // An owned scroller's offset is written by its owner alone: the saved
    // offset is handed to it (`restore`, the owner's offset mode) and this
    // keep only saves. `<Scroll own>`'s owner attaches before this (its
    // marker is inside the scroller: a child's layout effect runs first); an
    // owner attached by an ancestor's `useScrollOwner` would come after, and
    // throws at its attach. Unowned, this keep writes the offset itself, and
    // the owner refuses to attach meanwhile — so a `<Scroll>` whose `own`
    // flips while mounted throws too (a rollout prop, gone at plan task 11).
    const owner = ownerOfScroller(el) ?? null;
    const unownedMark = owner === null ? markKeptUnowned(el) : () => {};
    // `one`: throws when another live scroller keeps under this key (see
    // claimKeptKey). `many`: kept only while no other live scroller carries
    // it (the effect above).
    const release = instances === "one" ? claimKeptKey(el, key) : () => {};
    const unmark = markKept(el, key);
    const saved = store.read(key);
    // The follower on this scroller, once it marked it (see watchFollower).
    let follower: FollowerMark | null = null;
    let target =
      saved.kind === "value" &&
      (saved.value.doc !== DOCUMENT_ID ||
        (revival !== null && revival.claim(key, el))) &&
      saved.value.top > 0
        ? saved.value.top
        : null;

    const save = () => {
      // Mid-restore the saved target stands as written: a remount while the
      // page is still loading must find it again.
      if (target !== null) return;
      // A scroller with no layout box (under `display: none` — a hidden tab
      // being unloaded) reads 0, which is not where the reader left it: keep
      // what was saved while it was shown.
      if (!generatesBox(el)) return;
      // Only a parked follower's offset is the reader's place: following, the
      // reload opens it at the bottom anyway (an offset saved would park it),
      // and driving, the reader's scroll has not settled yet.
      if (follower !== null && follower.stance() !== "parked") {
        store.remove(key);
        return;
      }
      const top = el.scrollTop;
      if (top > 0) store.write(key, { top, doc: DOCUMENT_ID });
      else store.remove(key);
    };
    let saveTimer: ReturnType<typeof setTimeout> | null = null;
    const flush = () => {
      if (saveTimer !== null) clearTimeout(saveTimer);
      saveTimer = null;
      save();
    };
    // Trailing-edge debounce, not a poll: a scroll emits events at input
    // frequency and each would otherwise be a storage write.
    const onScroll = () => {
      if (target !== null) return;
      // A follower's offset changes stance-first (its watcher saves then):
      // while it is not parked, its scrolls save nothing.
      if (follower !== null && follower.stance() !== "parked") return;
      if (saveTimer !== null) clearTimeout(saveTimer);
      saveTimer = setTimeout(flush, SAVE_DEBOUNCE_MS);
    };

    // While a restore is pending, every DOM change under the scroller re-applies
    // it: content arriving is always a mutation, wherever it lands (a pane body
    // overflows from inside a full-height box, so no size observer on the
    // scroller's own children sees it grow). Observed only while pending.
    //
    // Reaching the offset does not end it: content above keeps settling after
    // it is first reachable (late blocks, highlighting), and the offset was read
    // off the SETTLED layout a reload reproduces. So the browser's scroll
    // anchoring stands down meanwhile — it would carry the reader along with
    // the half-built layout — and the offset is held until the reader acts.
    // Re-applied once per frame, after layout (watchMutations): `scrollHeight`
    // is free there, where per delivery it forced a layout of the half-built
    // content each time.
    const stopArrivals =
      target === null || owner !== null
        ? () => {}
        : watchMutations(el, { childList: true, subtree: true }, () => {
            apply();
          });
    const anchoring = el.style.overflowAnchor;
    // Tells a follower on this scroller it starts parked at the saved offset.
    const endRestore = target === null ? null : beginReloadRestore(el);
    // Why the restore ends: the reader took over, the follower on this
    // scroller follows again, or this keep gave it up (standing down).
    const stopRestoring = (
      why: "reader" | "follows" | "abandoned" = "reader",
    ) => {
      if (target === null) return;
      target = null;
      stopArrivals();
      if (owner !== null) releaseOwned();
      // A follower following owns the scroller's anchoring (it stands it
      // down while it pins the bottom): giving the old value back would undo
      // it. An owner holds its own.
      else if (why !== "follows") setAnchoring(el, anchoring);
      endRestore?.(why === "abandoned");
    };
    // Reader input ends it (a press, a gesture, a scroll key, find, an edit): what
    // they do with the scroller from then on is theirs.
    const readerTakesOver = () => stopRestoring();
    const apply = () => {
      if (target === null || owner !== null) return;
      const max = Math.max(0, el.scrollHeight - el.clientHeight);
      const top = Math.min(target, max);
      if (el.scrollTop !== top) el.scrollTop = top;
    };

    // Owned: the owner holds the offset as content arrives, with the
    // browser's anchoring off, until the reader takes over (a press, their
    // scroll, an edit, a navigation) — and says so.
    let releaseOwned = () => {};
    if (target !== null && owner !== null)
      releaseOwned = owner.restore(target, {
        onEnd: () => {
          releaseOwned = () => {};
          readerTakesOver();
        },
      });
    else if (target !== null) {
      setAnchoring(el, "none");
      // A shared key waits out the commit: a second instance mounting in it
      // stands this one down before anything is written (a microtask still
      // runs before paint).
      if (instances === "one") apply();
      else queueMicrotask(apply);
    }
    // Owned, the owner alone judges when the reader took over (`onEnd`): two
    // judges would end the hold at two moments.
    const unlisten =
      owner === null ? listenForNavigation(el, readerTakesOver) : () => {};
    let detached = false;
    const detach = () => {
      if (detached) return;
      detached = true;
      unmark();
      unownedMark();
      release();
      stopRestoring();
      unlisten();
      unlistenInput();
      el.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", flush);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    // A release ends nothing: its press already did. An edit does: the
    // reader typing in this scroller (an editor that took focus by itself,
    // or by Tab) must not be pulled back to the saved offset on each change.
    const unlistenInput =
      owner === null
        ? listenForReaderInput(el, (input) => {
            if (input !== "release") readerTakesOver();
          })
        : () => {};
    // A reload unmounts nothing: the page hiding is the last chance to save.
    window.addEventListener("pagehide", flush);
    // Standing down: this keep no longer owns the scroller's offset, and
    // what it kept no longer describes it. For good when a persisting
    // follower took the scroller; while another live scroller carries the
    // same shared key, until this one is alone again.
    const standDown = () => {
      if (saveTimer !== null) clearTimeout(saveTimer);
      saveTimer = null;
      stopRestoring("abandoned");
      detach();
      store.remove(key);
    };
    yieldKeyRef.current = standDown;
    const stopWatchingFollows = watchFollower(el, (f) => {
      if (detached) return;
      // A persisting follower took the scroller: its offset is the
      // follower's from now on.
      if (f.persists) {
        standDown();
        return;
      }
      follower = f;
      // Following again (the reader sent a turn, jumped, scrolled to the
      // end): the offset being put back is no longer theirs.
      if (f.stance() === "following") stopRestoring("follows");
      flush();
    });
    return () => {
      stopWatchingFollows();
      if (yieldKeyRef.current === standDown) yieldKeyRef.current = null;
      if (!detached) flush();
      detach();
    };
  }, [el, key, instances, store, revival, turn]);

  return ref;
}
