import {
  cn,
  SingleLineProvider,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import {
  useCollapsible,
  type CollapsibleContentBindProps,
  type CollapsibleTriggerBag,
  type UseCollapsibleOptions,
} from "./use-collapsible";
import { foldRegionId, registerFold, type FoldToken } from "./fold-token";
import { foldTiming } from "../../core";
import { useLatestRef } from "@plugins/primitives/plugins/latest-ref/web";
import { startFold, type FoldRun } from "./fold-clock";
import {
  useResizeObserver,
  useResizeObserverSet,
} from "@plugins/primitives/plugins/dom/plugins/element-size/web";
import { prefersReducedMotion } from "@plugins/primitives/plugins/css/plugins/motion/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { renderMode } from "@plugins/primitives/plugins/dom/plugins/render-mode/core";

const chevronRightIcon = symbol("chevron-right");

/**
 * What a compound collapsible publishes to the pieces under it: its state, and
 * the two bags — the trigger's (spread on a host that owns its element: a
 * `Row`, a `SectionHeaderRow`'s `trigger`) and the content's (spread on a
 * `FoldMotion`). The region's id is inside them, never on its own: a trigger
 * names the region the hook issued, and only a `FoldMotion` can be it.
 */
export interface CollapsibleCtx {
  /** For the trigger's chrome — never to gate the content. */
  open: boolean;
  toggle: () => void;
  triggerControlProps: CollapsibleTriggerBag;
  contentProps: CollapsibleContentBindProps;
}

const CollapsibleContext = createContext<CollapsibleCtx | null>(null);

function useCtx() {
  const ctx = useContext(CollapsibleContext);
  if (!ctx)
    throw new Error(
      "Collapsible compound components must be used inside <Collapsible>",
    );
  return ctx;
}

/**
 * Reads the compound collapsible context WITHOUT throwing when absent.
 * Returns null outside a <Collapsible>. Lets context-aware components (e.g.
 * SectionHeaderRow) spread the compound pattern's trigger bag while still
 * working standalone. The raw Ctx stays private.
 */
export function useCollapsibleContext(): CollapsibleCtx | null {
  return useContext(CollapsibleContext);
}

export interface CollapsibleProviderProps extends UseCollapsibleOptions {
  children: ReactNode;
}

/**
 * The open/toggle/aria state of a collapsible, WITHOUT the wrapper element —
 * `Collapsible` minus its `<div>`. Reach for it when the trigger and the content
 * must be **siblings in the parent's own layout** rather than nested inside a box
 * of the collapsible's making: a subgrid row (a wrapper would displace the
 * `col-span-full` children out of the grid), or a sticky stack (a wrapper becomes
 * each header's containing block, so the header un-pins when its own section
 * scrolls away — exactly what a stack must not do). Everything else should use
 * `Collapsible`, whose `<div>` gives the group a real box and the `data-state`
 * hook.
 */
export function CollapsibleProvider({
  defaultOpen,
  open: controlledOpen,
  onOpenChange,
  keep,
  warm,
  children,
}: CollapsibleProviderProps) {
  const { open, toggle, triggerControlProps, contentProps } = useCollapsible({
    defaultOpen,
    open: controlledOpen,
    onOpenChange,
    keep,
    warm,
  });

  const ctxValue = useMemo<CollapsibleCtx>(
    () => ({ open, toggle, triggerControlProps, contentProps }),
    [open, toggle, triggerControlProps, contentProps],
  );

  return <CollapsibleContext value={ctxValue}>{children}</CollapsibleContext>;
}

export interface CollapsibleProps extends CollapsibleProviderProps {
  className?: string;
}

/** The standard collapsible: `CollapsibleProvider` plus the wrapper element that
 *  gives the group a box, a `data-state` styling hook, and (for a plain sticky
 *  header inside it) its own sticky containing block. */
export function Collapsible({
  className,
  children,
  ...options
}: CollapsibleProps) {
  return (
    <CollapsibleProvider {...options}>
      <CollapsibleBox className={className}>{children}</CollapsibleBox>
    </CollapsibleProvider>
  );
}

/** The wrapper `Collapsible` adds over the provider. Private: it reads the context
 *  the provider just published, so `data-state` stays on the same element it
 *  always was. */
function CollapsibleBox({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const { open } = useCtx();
  return (
    <div
      data-slot="collapsible"
      data-state={open ? "open" : "closed"}
      className={className}
    >
      {children}
    </div>
  );
}

export interface CollapsibleTriggerProps extends ComponentProps<"button"> {}

export function CollapsibleTrigger({
  className,
  onPointerEnter,
  onPointerLeave,
  onFocus,
  onBlur,
  ...props
}: CollapsibleTriggerProps) {
  const { open, triggerControlProps: trigger } = useCtx();

  return (
    // Line container: single-line by contract (the `region-line` root already
    // carries the structural `whitespace-nowrap`; this adds the leaf ellipsis layer).
    <SingleLineProvider value={true}>
      <button
        type="button"
        data-slot="collapsible-trigger"
        data-state={open ? "open" : "closed"}
        aria-expanded={trigger["aria-expanded"]}
        aria-controls={trigger["aria-controls"]}
        onClick={trigger.onClick}
        onPointerEnter={(e) => {
          trigger.onPointerEnter();
          onPointerEnter?.(e);
        }}
        onPointerLeave={(e) => {
          trigger.onPointerLeave();
          onPointerLeave?.(e);
        }}
        onFocus={(e) => {
          trigger.onFocus();
          onFocus?.(e);
        }}
        onBlur={(e) => {
          trigger.onBlur();
          onBlur?.(e);
        }}
        // eslint-disable-next-line layout/no-adhoc-layout -- the trigger is a real <button> (needs type=button); Stack/Frame can't carry button-only attrs, so the flex row stays here
        className={cn("flex w-full region-line text-left", className)}
        {...props}
      />
    </SingleLineProvider>
  );
}

export interface CollapsibleContentProps extends Omit<
  ComponentProps<"div">,
  "id" | "role"
> {}

/**
 * The content, while open — and, after a close, until its fold-away has run.
 *
 * The motion lives on a wrapper the primitive owns, never on the caller's box:
 * the caller's `className` (padding, a border, a rule) stays on the inner box,
 * so a fold tweens the whole of it down to nothing rather than stopping at its
 * padding and then jumping. Only a change of `open` after mount animates —
 * content that starts open appears as it always did, so a page full of open
 * sections does not unfold on load.
 */
export function CollapsibleContent({
  className,
  children,
  ...props
}: CollapsibleContentProps) {
  const { contentProps } = useCtx();
  return (
    <FoldMotion {...contentProps} data-slot="collapsible-content">
      <div className={className} {...props}>
        {children}
      </div>
    </FoldMotion>
  );
}

/**
 * A fold's region id and role come only from its fold token, so neither is a
 * prop: a box cannot hand-name the region a trigger's `aria-controls` points
 * at.
 */
export interface FoldMotionProps extends Omit<
  ComponentProps<"div">,
  "id" | "role"
> {
  /** Shown, or folded away. */
  open: boolean;
  /**
   * Keep the children mounted while closed (hidden, `display: none`), so an
   * unfold starts at once instead of after mounting them — `useCollapsible`'s
   * `warm`, held while the pointer rests on the trigger or focus is on it.
   * Default false: closed content is unmounted.
   */
  warm?: boolean;
  /**
   * Called once an unfold has settled at its full height — the moment the
   * content's final layout is on screen (e.g. to scroll an action inside it
   * into view). Not called for a fold-away, nor for content that starts open.
   */
  onOpened?: () => void;
  /**
   * Called once a fold-away has run, as the box unmounts (a peek: as it
   * settles at its clamp) — so an owner
   * keeping content drawn only for its fold-away (a row that left a list)
   * can let it go. Not called for content that starts closed.
   */
  onClosed?: () => void;
  /**
   * What the closed content is. `"disclosure"` (default): content a reader
   * opens — so a static render, which nothing can open, writes it into the
   * markup, hidden. `"state"`: one state of a flow the fold swaps between (a
   * form and the confirmation that replaces it once sent) — closed, it does
   * not exist yet, so a static render leaves it out, as a live page does.
   */
  kind?: "disclosure" | "state";
  /**
   * Closed, the content stays drawn and live, clamped to this height (a CSS
   * length, e.g. `"4.6lh"`) and fading out at its foot: a preview that is the
   * content itself, not a copy of it. A clamped editor folds this way — closed,
   * its first lines are still the editor (click, caret, typing), and the
   * unfold and fold-away tween the clamp to the full height and back on the
   * same element, so nothing remounts and its caret and undo history survive a
   * toggle. Absent: closed content is folded away entirely (and unmounted).
   * With a peek, `warm` and a closed `kind` mean nothing: the content is
   * always mounted. A changed `peek` moves the clamp at once while the fold
   * rests closed (a line measured inside the content: Mail's quoted history,
   * clamped where its frame reports it starts); a fold in flight keeps the
   * one it started with.
   *
   * Whether the content is taller than its peek is measured (its rendered
   * height, on every resize — never guessed from characters or lines): content
   * that fits has nothing to unfold, so it neither fades nor is clipped, and
   * `onPeekOverflow` tells the caller, who draws no trigger for it.
   */
  peek?: string;
  /**
   * With a `peek`: called with whether the content is taller than the peek,
   * once first measured (before the first paint) and whenever that changes —
   * so a caller offers its trigger only for content that has more to show
   * (`expandable`'s Show more). Not called without a `peek`.
   */
  onPeekOverflow?: (overflows: boolean) => void;
  /**
   * How a closed peek's foot reads: `"fade"` (default) — the content fades
   * out over its last lines, a preview cut mid-way; `"cut"` — a plain edge,
   * for a clamp at a line the content itself marks as an end (Mail's body
   * before its quoted history: the reply is whole, nothing reads as cut).
   */
  peekEdge?: "fade" | "cut";
  /**
   * The collapsible region this box is: the token from `contentProps` /
   * `partProps(key)` (spread them, never pass it by hand). The box takes the
   * region's id — the one its trigger's `aria-controls` names — and the
   * `region` role, and registers under the token while mounted. Absent, the
   * box is a bare fold with no trigger (a tree node's children).
   */
  fold?: FoldToken;
}

/**
 * The fold itself, without the collapsible's state or semantics: a box that
 * holds its children while `open` and tweens their height and opacity when
 * `open` flips — kept mounted (and `inert`) after a close until its fold-away
 * has run, then unmounted; while it folds away it draws the children it last
 * drew open, so content its owner drops on close still folds.
 * `CollapsibleContent` is this box plus the context's `contentProps`; `<FoldMotion {...contentProps}>` is the same for a hook's
 * own trigger. With no `fold`, it is a bare fold whose open state lives
 * elsewhere and which carries no `region` — a tree node's children, opened by
 * the tree's own expand model.
 *
 * The props land on the moving box, so keep padding and borders on a box
 * INSIDE it: the tween clips this box, and anything on it would stop the fold
 * at its padding and then jump.
 */
export function FoldMotion({
  open,
  warm = false,
  onOpened,
  onClosed,
  kind = "disclosure",
  peek,
  peekEdge = "fade",
  onPeekOverflow,
  fold,
  children,
  className,
  style,
  ...props
}: FoldMotionProps) {
  const { ref, present, opened, overflows } = useFoldMotion(
    open,
    peek,
    onOpened,
    onClosed,
    onPeekOverflow,
  );
  useFoldRegistration(fold, open, opened);
  // A fold-away draws what was open: the children of the last render while
  // `open`, held until the fold-away has run, then let go. An owner that
  // stops drawing the content in the commit that closes it (a live section
  // releasing its rows read on collapse) would otherwise leave the tween
  // nothing to fold — its first frame measured over the emptied box, the
  // content gone at once and everything below jumping up.
  const [openChildren, setOpenChildren] = useState<ReactNode>(children);
  // A peek is always drawn live, so it holds nothing.
  if (
    peek === undefined &&
    (open ? openChildren !== children : !present && openChildren !== null)
  )
    setOpenChildren(open ? children : null);
  // A peek is always drawn live: closed, it is the content, not a memory of it.
  const drawn =
    open || !present || peek !== undefined ? children : openChildren;
  // A static render (HTML for robots, never hydrated) has no click to open a
  // fold with, so a closed disclosure's content is written into the markup,
  // hidden. A closed state is not content: it is left out, as live.
  const staticRender = renderMode() === "static" && kind === "disclosure";
  // Warm and closed: the same element, so opening keeps the mounted children.
  if (!present && !warm && !staticRender) return null;
  return (
    <div
      {...props}
      className={cn(
        peek !== undefined && peekEdge === "fade" && PEEK_FADE,
        className,
      )}
      {...(fold === undefined
        ? {}
        : { id: foldRegionId(fold), role: "region" as const })}
      ref={ref}
      data-state={open ? "open" : "closed"}
      // A peek's fade is for content cut by the clamp: one that fits shows
      // whole, unfaded.
      data-peek-overflows={overflows === true ? "" : undefined}
      // Closed and still mounted: laid out nowhere. Static: the `hidden`
      // attribute (the static snapshot is hidden whole anyway, so its text is
      // what counts). Warm: an inline `display: none`, so no class on the box
      // can out-rank it.
      hidden={!present && staticRender ? true : undefined}
      style={present || staticRender ? style : { ...style, display: "none" }}
      // Folding away: still painted, no longer there for focus or a reader.
      // A peek stays live closed: its preview is the content.
      inert={!open && peek === undefined}
    >
      {drawn}
    </div>
  );
}

/**
 * A closed peek's foot fades out over its last lines — when the clamp cuts
 * its content (`data-peek-overflows`). The clamp itself is inline, written by
 * the fold (`useFoldMotion`) with the tween that moves it.
 */
const PEEK_FADE =
  "data-[state=closed]:data-[peek-overflows]:[mask-image:linear-gradient(to_bottom,black_calc(100%_-_3lh),transparent)]";

/**
 * Registers a mounted `FoldMotion` under its fold token — closed and cold
 * (drawing nothing) included: the component is there, so a flip reaches it —
 * with the open state it renders and whether it saw a flip to open
 * (re-registered on each change). What the fold check (`fold-check.ts`) reads
 * to tell a region that unfolds from one nothing draws or one gated on `open`.
 */
function useFoldRegistration(
  fold: FoldToken | undefined,
  open: boolean,
  opened: boolean,
) {
  useLayoutEffect(() => {
    if (fold === undefined) return;
    return registerFold(fold, { open, opened });
  }, [fold, open, opened]);
}

/**
 * Tweens a box's height between 0 (or a `peek`'s clamp) and its settled
 * height when `open` flips, keeping it mounted (`present`) until a close has
 * finished — a peek for good, resting closed at its clamp. A flip mid-tween
 * starts from where the box is, so a quick double click reverses smoothly.
 * Under `prefers-reduced-motion` the tween has no duration — the same states,
 * no motion.
 *
 * The tween drives `max-height`, not `height`, and its far end is the box's
 * own measured size with the cap released — never `scrollHeight`. For a block
 * the two are the same motion. For a box its parent sizes — a `flex-1` body
 * sharing a column with its siblings — a `height` is overridden by the flex
 * basis and `scrollHeight` is the parent's allocation's inside, so only a cap
 * on the measured box folds it (and its siblings take the room back as it
 * goes).
 *
 * The tween starts on the first frame AFTER the commit, on the real clock.
 * Opening mounts the content, and mounting a long list of rows can hold the
 * main thread for hundreds of milliseconds. The browser dates an animation from
 * its frame clock, which was stamped before that work ran — so a tween created
 * in the commit (or even in the next frame's callback, whose stamp also
 * predates the long task) has already elapsed by the time anything paints, and
 * the content snaps open: the fold-away (whose content is already mounted)
 * animated, the unfold did not. So the commit only PINS the box at its first
 * frame (inline height + opacity, clipped); the tween starts on the next
 * animation frame (`startFold`, the clock every fold shares), measuring the
 * natural height there — after whatever the mount rendered — from
 * `performance.now()` rather than the stale frame stamp. A slow mount delays
 * the motion instead of swallowing it.
 */
function useFoldMotion(
  open: boolean,
  peek: string | undefined,
  onOpened?: () => void,
  onClosed?: () => void,
  onPeekOverflow?: (overflows: boolean) => void,
) {
  const ref = useRef<HTMLDivElement>(null);
  const onOpenedRef = useLatestRef(onOpened);
  const onClosedRef = useLatestRef(onClosed);
  const onPeekOverflowRef = useLatestRef(onPeekOverflow);
  const openRef = useLatestRef(open);
  // Read by a fold when it runs: a changed peek must not replay the last one.
  const peekRef = useLatestRef(peek);
  /** The tween in flight, and the box it runs on. */
  const running = useRef<{ anim: Animation; el: HTMLElement } | null>(null);
  /** The box is pinned at a tween's first frame, waiting for its start. */
  const pinned = useRef(false);
  /** A fold-away's run, ended in the commit that unmounts its box. */
  const endAtUnmount = useRef<FoldRun | null>(null);
  /**
   * An unfold in flight follows its content: what to do when a content box
   * changes size, and how to stop watching. Watched only while the unfold
   * runs, so a settled fold costs no observation.
   */
  const following = useRef<{
    /** The tween it follows now (a restart hands over its own). */
    anim: Animation | null;
    retarget: () => void;
    release: () => void;
  }>(null);
  const watch = useResizeObserverSet(() => following.current?.retarget());
  const [present, setPresent] = useState(open);
  const [prevOpen, setPrevOpen] = useState(open);
  const [motion, setMotion] = useState<{ opening: boolean } | null>(null);
  /**
   * A peek's content taller than its clamp: null until first measured (before
   * the first paint). What the fade, the resting clip and the caller's
   * trigger hang on.
   */
  const [overflows, setOverflows] = useState<boolean | null>(null);
  const overflowsRef = useLatestRef(overflows);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) setPresent(true);
    setMotion({ opening: open });
  }

  /**
   * Whether a peek's content is taller than its clamp. Closed at rest, the
   * content's own height (its boxes' span, never capped) against the box as
   * the APPLIED clamp holds it — a pure read. Open, the clamp is not applied
   * and the answer cannot change what is drawn, so it is measured only while
   * not known yet (a peek mounted open), in the write: clamped for the read
   * and released again, never between other readers' reads. Not while a
   * tween moves the box (its frame is no rest): a fold settling closed
   * measures again. The write sets the resting clip (a closed peek whose
   * content fits clips nothing) and the state.
   */
  const measurePeek = (): (() => void) | undefined => {
    const el = ref.current;
    const clamp = peekRef.current;
    if (el === null || clamp === undefined) return;
    if (running.current !== null || pinned.current) return;
    const settle = (next: boolean) => {
      if (!openRef.current && running.current === null && !pinned.current)
        el.style.overflow = restingOverflow(next);
      if (next === overflowsRef.current) return;
      setOverflows(next);
      onPeekOverflowRef.current?.(next);
    };
    if (openRef.current) {
      if (overflowsRef.current !== null) return;
      return () => settle(contentHeight(el) > heightAt(el, clamp) + 1);
    }
    const next = contentHeight(el) > el.getBoundingClientRect().height + 1;
    return () => settle(next);
  };

  useLayoutEffect(() => {
    const el = ref.current;
    if (motion === null || el === null) return;
    const peek = peekRef.current;
    // Interrupted: start from the in-flight frame — a running tween's, or the
    // pinned first frame of one that has not started yet. Otherwise from the
    // far end. Only this box's own tween: a fold-away that unmounted its box
    // leaves its (held) animation on the detached node, which a reopen must not
    // start from.
    const prior = running.current?.el === el ? running.current.anim : null;
    const from =
      prior || pinned.current
        ? {
            height: el.getBoundingClientRect().height,
            opacity: Number(getComputedStyle(el).opacity),
          }
        : peek !== undefined
          ? // From where it rests: at its (inline) clamp, or open.
            { height: el.getBoundingClientRect().height, opacity: 1 }
          : {
              height: motion.opening ? 0 : el.getBoundingClientRect().height,
              opacity: motion.opening ? 0 : 1,
            };
    prior?.cancel();
    running.current = null;
    el.style.overflow = "hidden";

    const start = (
      reduced: boolean,
      startTime: number,
      from: { height: number; opacity: number },
    ) => {
      pinned.current = false;
      // Released first, so an unfold measures the size the box settles at.
      el.style.maxHeight = "";
      el.style.opacity = "";
      // A peek folds away to its clamp.
      const to = motion.opening
        ? el.getBoundingClientRect().height
        : peek !== undefined
          ? heightAt(el, peek)
          : 0;
      const toOpacity = motion.opening || peek !== undefined ? 1 : 0;
      // An unfold follows its content: content that sizes itself after the
      // mount (a fitted iframe reporting its document's height, an image
      // loading) changes the far end mid-tween, so the tween retargets from
      // the frame it is at instead of settling at a stale height and jumping.
      // Its height is read here with `to`, while layout is clean.
      const follow =
        motion.opening && !reduced
          ? (following.current ?? followContent())
          : null;
      const timing = foldTiming({
        opening: motion.opening,
        distance: to - from.height,
      });
      const anim = el.animate(
        [
          { maxHeight: `${from.height}px`, opacity: from.opacity },
          { maxHeight: `${to}px`, opacity: toOpacity },
        ],
        {
          duration: reduced ? 0 : timing.duration,
          easing: timing.easing,
          // Backwards: a frame stamped before the start time below still
          // paints the first keyframe, never the unclipped box. A fold-away
          // also holds its last frame (height 0) until React unmounts the box.
          // Without it the animation's effect drops the moment it finishes, a
          // commit before the unmount lands, and the full content paints for
          // one frame between the collapse and its removal.
          // A peek is never unmounted: its inline clamp holds the far end.
          fill: motion.opening || peek !== undefined ? "backwards" : "both",
        },
      );
      anim.startTime = startTime;
      running.current = { anim, el };
      if (follow) follow.anim = anim;
      anim.onfinish = () => {
        unfollow();
        if (!motion.opening && peek === undefined) {
          // The fold's layout is not over yet: the box leaves, and with it
          // whatever its owner drops in the same commit (`onClosed`: a
          // `PinnedFold` head un-pinning into the flow). Its run ends in that
          // commit (`endAtUnmount`), so an owned scroller reconciles the frame
          // that lays it out — ended here, the head's drop into the flow
          // (Mail: 8 px) came a commit after the motion and nothing saw it.
          // The old hold on an unowned scroller lets go here, as before.
          run.landed();
          endAtUnmount.current = run;
          // Stays `running`: a reopen landing before the unmount must cancel
          // this held frame, and starts from it (height 0).
          setPresent(false);
          onClosedRef.current?.();
          return;
        }
        // In layout at its far end: the fold is over.
        run.end();
        running.current = null;
        if (!motion.opening && peek !== undefined) {
          // Settled at a peek: clamped and clipped, as it rests closed —
          // unless its content fits the clamp, with nothing to cut. At the
          // peek asked for now: one changed mid-fold applies as it lands.
          el.style.maxHeight = peekRef.current ?? peek;
          el.style.overflow = restingOverflow(overflowsRef.current);
          measurePeek()?.();
          onClosedRef.current?.();
          return;
        }
        // Settled open: natural height again, and nothing clipped (a sticky
        // header or a spilling popover inside must not be cut by the fold).
        el.style.overflow = "";
        measurePeek()?.();
        onOpenedRef.current?.();
      };
    };

    /**
     * Watches the content's own boxes (never capped by the tween) and, once
     * the content's height moves, restarts the unfold from the in-flight
     * frame towards the new far end. In the watcher's frame callback, before
     * paint: releasing the cap to measure is never drawn.
     *
     * Watched ONCE per unfold — a restart hands over its tween, so it queues
     * no read of its own. A restart is decided by the content's height (the
     * span of its boxes) CHANGING from its last read, never by comparing it
     * with the far end: that is the box's height, which a parent may set apart
     * from the content (a flex item its column shrinks: the sidebar's "More"
     * fold, 82px over 128px of items). The two never agreed there, and each
     * restart re-watched the content, whose first measure restarted it again:
     * 50 after-layout passes every frame (report-1796387248-81y2tz).
     */
    const followContent = () => {
      const boxes = contentBoxes(el);
      let extent = contentSpan(boxes);
      const follow = {
        anim: null as Animation | null,
        retarget: () => {
          if (running.current?.anim !== follow.anim || !follow.anim) return;
          const now = contentSpan(boxes);
          if (Math.abs(now - extent) < 1) return;
          extent = now;
          const at = {
            height: el.getBoundingClientRect().height,
            opacity: Number(getComputedStyle(el).opacity),
          };
          follow.anim.onfinish = null;
          follow.anim.cancel();
          running.current = null;
          start(false, performance.now(), at);
        },
        release: () => {},
      };
      following.current = follow;
      const releases = boxes.map((box) => watch(box));
      follow.release = () => releases.forEach((release) => release());
      return follow;
    };
    const unfollow = () => {
      following.current?.release();
      following.current = null;
    };
    unfollow();

    // No motion wanted: nothing to protect from a slow commit, and pinning
    // would paint one empty frame for nothing.
    const reduced = prefersReducedMotion();
    if (!reduced) {
      // Pin the first frame now (before paint), start the tween next frame.
      el.style.maxHeight = `${from.height}px`;
      el.style.opacity = String(from.opacity);
      pinned.current = true;
    }
    // The fold declares its motion until it lands (`startFold`): an owned
    // scroller keeps what the reader pressed still through it. A flip before
    // the end re-runs this from the in-flight frame; an unmount drops the box
    // with it.
    const run = startFold(
      el,
      {
        // Compensates for: rollout — only a scroller not owned yet takes the
        // old hold (task-1797374169-4kx109, goes at plan task 11).
        unownedHold: () => ({
          closes: !motion.opening,
          anchor: unownedFoldAnchor(el),
        }),
        immediate: reduced,
      },
      (startTime) => start(reduced, startTime, from),
    );
    return () => {
      run.end();
      if (endAtUnmount.current === run) endAtUnmount.current = null;
      unfollow();
    };
  }, [motion, peekRef, onOpenedRef, onClosedRef, overflowsRef, watch]);

  // The commit that unmounts a folded-away box (and lays out what its owner
  // dropped with it) ends its run: see `anim.onfinish`.
  useLayoutEffect(() => {
    if (present) return;
    endAtUnmount.current?.end();
    endAtUnmount.current = null;
  }, [present]);

  // A closed peek rests at its clamp: capped, its overflow hidden (not
  // clipped: a caret moving below the clamp scrolls the preview). Inline, as
  // the tween writes it, so a fold moves it and settles it the same way. On
  // mount closed, and whenever the peek changes while it rests closed — a
  // fold in flight (or pinned at its first frame) keeps its own far end.
  useLayoutEffect(() => {
    const el = ref.current;
    if (peek === undefined || open || el === null) return;
    if (running.current !== null || pinned.current) return;
    el.style.maxHeight = peek;
    el.style.overflow = restingOverflow(overflowsRef.current);
  }, [peek, motion, open, overflowsRef]);

  // On mount (after layout, before paint, batched with every other read) and
  // on every resize of the content's own boxes — re-resolved as they change.
  // The box itself too: its first measure runs even for content with no box
  // of its own (bare text). In the observer's own delivery, before paint
  // (`debounce: false`): content outgrowing the clamp is never painted
  // unclipped over what follows for a frame.
  useResizeObserver(
    () =>
      peek === undefined || ref.current === null
        ? null
        : [ref.current, ...contentBoxes(ref.current)],
    measurePeek,
    { deps: [peek], debounce: false },
  );

  // Saw a flip to open while mounted: the unfold this fold drew. A peek is
  // always present: closed, it rests at its clamp.
  return {
    ref,
    present: present || peek !== undefined,
    opened: motion?.opening === true,
    overflows: peek === undefined ? null : overflows,
  };
}

/**
 * A closed peek's resting overflow: `hidden` (not `clip`: a caret moving
 * below the clamp scrolls the preview) while the content is or may be cut;
 * none once it is measured to fit, so a focus ring or shadow at its edge is
 * not cut by a clamp that cuts nothing.
 */
function restingOverflow(overflows: boolean | null): string {
  return overflows === false ? "" : "hidden";
}

/** The height a box has clamped to `maxHeight` (a peek's), its inline cap
 *  put back after the read — a pure read when it is already that cap. */
function heightAt(el: HTMLElement, maxHeight: string): number {
  const prior = el.style.maxHeight;
  if (prior === maxHeight) return el.getBoundingClientRect().height;
  el.style.maxHeight = maxHeight;
  const height = el.getBoundingClientRect().height;
  el.style.maxHeight = prior;
  return height;
}

/**
 * The boxes a fold's content is laid out in: the box's children, seen through
 * `display: contents` wrappers (a slot's item box), which generate no box —
 * a ResizeObserver on one never reports, so watching it would follow nothing.
 */
function contentBoxes(box: Element): Element[] {
  const boxes: Element[] = [];
  for (const child of box.children) {
    if (getComputedStyle(child).display === "contents")
      boxes.push(...contentBoxes(child));
    else boxes.push(child);
  }
  return boxes;
}

/** A fold's content height, whatever its box is capped to: the span of its
 *  boxes, or — bare text, no box of its own — the box's scroll height. */
function contentHeight(box: HTMLElement): number {
  const boxes = contentBoxes(box);
  return boxes.length === 0 ? box.scrollHeight : contentSpan(boxes);
}

/** The height the boxes span, first top to last bottom: the content's own,
 *  whatever the box around it is capped or stretched to. */
function contentSpan(boxes: readonly Element[]): number {
  let top = Infinity;
  let bottom = -Infinity;
  for (const box of boxes) {
    const r = box.getBoundingClientRect();
    top = Math.min(top, r.top);
    bottom = Math.max(bottom, r.bottom);
  }
  return bottom > top ? bottom - top : 0;
}

/**
 * Compensates for: rollout (task-1797374169-4kx109) — only the old hold on a
 * scroller the owner does not own yet asks it; it goes with that hold at plan
 * task 11. On an owned scroller what stays still is what the reader pressed.
 *
 * The line a fold hangs from — kept where it is on screen while a fold-away
 * lands. The trigger that controls the box (`aria-controls` naming its id),
 * wherever it sits: above the content (a section's header) or BELOW it (a
 * "show fewer" at the end of a list). Anchoring the element before the box
 * there held nothing: the content above the trigger folded away, the
 * scroller's end was held, and a reader scrolled to the trigger was left
 * looking at empty room with every row above the viewport (the health
 * report's "v" in its scrolled popover). A box with no controlling trigger
 * (a tree node's children, folded by the tree's own model) hangs from the
 * element before it.
 */
function unownedFoldAnchor(box: HTMLElement): Element | null {
  const trigger = box.id
    ? box.ownerDocument.querySelector(
        `[aria-controls~="${CSS.escape(box.id)}"]`,
      )
    : null;
  return trigger ?? box.previousElementSibling;
}

export interface CollapsibleChevronProps {
  open?: boolean;
  className?: string;
  /** A part name for the chevron's svg (a DataView group header's `dv.group-chevron`). */
  "data-part"?: string;
}

export function CollapsibleChevron({
  open: openProp,
  className,
  "data-part": part,
}: CollapsibleChevronProps) {
  const ctx = useContext(CollapsibleContext);
  const open = openProp ?? ctx?.open ?? false;

  return (
    <Icon
      icon={chevronRightIcon}
      data-part={part}
      // eslint-disable-next-line layout/no-adhoc-layout -- rigid chevron indicator placed in arbitrary trigger rows; must never shrink
      className={cn(
        "shrink-0 transition-transform duration-200",
        open && "rotate-90",
        className,
      )}
    />
  );
}
