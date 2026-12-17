import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { foldTiming } from "@plugins/primitives/plugins/collapsible/core";
import { startFold } from "@plugins/primitives/plugins/collapsible/web";
import { prefersReducedMotion } from "@plugins/primitives/plugins/css/plugins/motion/web";
import {
  awaitedReveal,
  detectContinuation,
  detectDeparture,
  detectDisclosure,
  withFoldingRows,
  NOTHING_AWAITED,
  type AwaitedReveal,
  type FoldingRow,
  type IsStandIn,
  type RowDisclosure,
} from "../../core";
import { planRowFold, rowKeyframe, type FoldPlan } from "./fold-plan";

export interface UseRowFoldOptions<T> {
  /** The rows as the owner flattened them — hidden ones already gone. */
  items: readonly T[];
  getKey: (item: T, index: number) => string;
  /**
   * The open disclosures `items` were flattened under, in the owner's key
   * space: a tree's expanded ids, a table's open groups and folds. A change
   * of `items` that comes with a flip here is a disclosure and folds; any
   * other change (a window scrolling, a search, live data, a page) is drawn
   * as it lands. `undefined`: the list has no disclosures, nothing folds.
   */
  openKeys: ReadonlySet<string> | undefined;
  /**
   * Lines drawn in place of rows not listed yet — a lazy node's "Loading…"
   * placeholder, a section's footer. A toggle that revealed only these is
   * still awaited: the rows landing in their place later fold in. Default:
   * none.
   */
  isStandIn?: IsStandIn<T>;
  /**
   * What `items` is a window of, as one string: a view's filter, sort,
   * search and grouping. While it holds, rows that only LEAVE the list (a
   * thread archived, a task deleted — here or by live data) fold out like
   * hidden rows (`detectDeparture`); a change that comes with a new `query`
   * (a filter narrowing the list) lands as it is. `undefined`: rows leaving
   * land as they are.
   */
  query?: string;
  /**
   * What of a row folding out the owner does NOT list anywhere now (another
   * section of the same view, nested under another row): `null` when the row
   * itself is listed (it moved: it is not leaving, so it does not fold out —
   * and a row already folding out stops drawing here the commit it is listed,
   * the two reads of a move can land a commit apart); else the row as it may
   * still be drawn — what it draws nested (attached rows) taken out where the
   * owner lists it now. The same item back when nothing of it is listed.
   * Re-read on every render, so a held row never draws a key the owner draws
   * live: one row in two places is two focus stops of one key
   * (report-1797369717-ocsq8d). Default: nothing is listed elsewhere.
   */
  unlisted?: (item: T) => T | null;
}

export interface RowFoldHostProps {
  "data-row-fold-host": string;
}

/** Spread on an element of the host's column that is no row (a table's
 *  column header): the fold leaves it where it is, and the check that the
 *  host's rows are marked does not count it. */
export interface RowFoldChromeProps {
  "data-row-fold-chrome": "";
}

/** Spread on each row's outermost element (in the host's one column). */
export interface RowFoldProps {
  "data-row-fold": string;
  /** A hidden row folding away: still painted, no longer there for focus or
   *  a reader. */
  inert: boolean;
}

/**
 * A flat-list disclosure trigger: spread on the control that opens and closes
 * one open key. The only spelling of a flat-list trigger — it reads
 * `openKeys`, the set the rows were flattened under, so the trigger cannot
 * say "open" while the fold draws the rows closed.
 */
export interface RowFoldTriggerProps {
  "aria-expanded": boolean;
}

export interface RowFold<T> {
  /** What to draw: `items`, plus the hidden rows still folding away, in
   *  their old places. */
  items: readonly T[];
  /** Spread on the element whose column the rows are laid out in. Props, not a
   *  ref: the host already has its own refs, and nothing needs composing. */
  hostProps: RowFoldHostProps;
  rowProps: (key: string) => RowFoldProps;
  /** Spread on what the host draws that is no row (`RowFoldChromeProps`). */
  chromeProps: RowFoldChromeProps;
  /** Rows the fold in flight reveals or hides (0 when none) — how far past
   *  its window a windowed list must draw so the rows sliding through the
   *  viewport exist. */
  inFlight: number;
}

/**
 * Disclosure motion for a flat list: rows a disclosure reveals grow in, rows
 * it hides fold out, and the rows below slide — the motion a nested
 * `FoldMotion` box gives its content, for a list whose disclosure inserts
 * sibling rows instead.
 *
 * The renderer owns it: `VirtualRows` and `DataTable` call it, so every list
 * drawn through them folds once its owner passes `openKeys` — the open state
 * it flattened under, which an expand model has anyway. Nothing per call
 * site records "this change was a toggle": the flip of an open key IS the
 * signal (`detectDisclosure`).
 *
 * Same clock as `FoldMotion` (`startFold`): the commit pins every row at its
 * first frame, the tween starts on the next animation frame from
 * `performance.now()` (a slow mount delays it rather than swallowing it),
 * hidden rows unmount once it
 * ends, and under `prefers-reduced-motion` nothing folds at all. A disclosure
 * landing mid-fold ends the one in flight where it is.
 */
export function useRowFold<T>(
  options: UseRowFoldOptions<T> & { openKeys: ReadonlySet<string> },
): RowFoldWithDisclosures<T>;
export function useRowFold<T>(options: UseRowFoldOptions<T>): RowFold<T>;
export function useRowFold<T>({
  items,
  getKey,
  openKeys,
  isStandIn = NO_STAND_INS,
  query,
  unlisted,
}: UseRowFoldOptions<T>): RowFold<T> | RowFoldWithDisclosures<T> {
  const hostId = useId();
  // The last toggle's reveal, while it may still be arriving (`awaitedReveal`).
  const [seen, setSeen] = useState({
    items,
    openKeys,
    query,
    awaited: NOTHING_AWAITED,
  });
  const [disclosure, setDisclosure] = useState<RowDisclosure<T> | null>(null);
  let next = disclosure;
  if (
    seen.items !== items ||
    seen.openKeys !== openKeys ||
    seen.query !== query
  ) {
    const step = foldStep({
      prevItems: seen.items,
      nextItems: items,
      prevOpen: seen.openKeys,
      nextOpen: openKeys,
      // A departure is read only while the list is a window of the same
      // thing: the owner's `query` unchanged.
      departures: query !== undefined && seen.query === query,
      unlisted,
      awaited: seen.awaited,
      getKey,
      isStandIn,
    });
    setSeen({ items, openKeys, query, awaited: step.awaited });
    if (step.disclosure !== null) next = step.disclosure;
  }
  // A row folding out that the owner lists again in another of its lists (a
  // move whose two halves landed a commit apart: it left here first) leaves
  // the fold at once, and one still folding out draws only what the owner
  // does not list now (`unlisted`) — drawn there, it is not drawn here too:
  // two copies were two focus stops of one key (report-1797369717-ocsq8d).
  // The fold re-plans over the rows it still hides.
  if (next !== null && unlisted !== undefined) {
    const hidden = stillUnlisted(next.hidden, unlisted);
    if (hidden !== next.hidden)
      next =
        hidden.length === 0 && next.revealed.size === 0
          ? null
          : { ...next, hidden };
  }
  if (next !== disclosure) setDisclosure(next);

  const drawn = useMemo(
    () =>
      disclosure === null ? items : withFoldingRows(items, disclosure, getKey),
    [items, disclosure, getKey],
  );
  const hiddenKeys = useMemo(
    () => new Set(disclosure?.hidden.map((row) => row.key)),
    [disclosure],
  );
  // The disclosure in effect when a row was last marked (`rowProps` called
  // while rendering it): a commit whose rows were drawn, read by the host
  // check — a renderer drawing no rows (an empty table's label) owes no host.
  const markedUnder = useRef<RowDisclosure<T> | null>(null);
  // The tween in flight, for rows drawn after it started (`slideLateRows`).
  const inFlight = useRef<LateRowSlide | null>(null);
  const drawnOrder = useMemo(
    () => new Map(drawn.map((item, i) => [getKey(item, i), i])),
    [drawn, getKey],
  );

  useLayoutEffect(() => {
    if (disclosure === null) return;
    // A quoted attribute value needs no escaping: a `useId` holds no quote.
    const hostEl = document.querySelector<HTMLElement>(
      `[data-row-fold-host="${hostId}"]`,
    );
    // No flaw: a renderer that places its own rows (a window, a grid) spreads
    // `hostProps` itself — no component can own that placement for it. A plain
    // column has `RowFoldColumn`, which spreads it. Rows drawn with no host
    // would otherwise land as a jump, silently. A render that drew no row (a
    // table showing its empty label in place of its grid) owes no host.
    if (hostEl === null) {
      if (markedUnder.current !== disclosure) return;
      throw new Error(
        `useRowFold: a fold was read but no element carries its hostProps (data-row-fold-host="${hostId}") — spread \`fold.hostProps\` on the rows' column, or draw it with RowFoldColumn`,
      );
    }
    assertRowsMarked(hostEl);
    // The fold owns the geometry of what it moves: a row folding away keeps
    // the box it had at the commit for the whole tween, whatever its content
    // does meanwhile (`FrozenRows`).
    const frozen = new FrozenRows(hostEl, hiddenKeys);
    const plan = () =>
      planRowFold(hostEl, disclosure.revealed, hiddenKeys, window.innerHeight);
    const pinned = new PinnedRows();
    const running: Animation[] = [];
    // The host's own bottom margin, which the fold offsets: what follows the
    // host rides on it (`FoldPlan.follow`).
    const baseMargin = parseFloat(getComputedStyle(hostEl).marginBottom) || 0;
    const followFrame = (y: number): Keyframe => ({
      marginBottom: `${baseMargin + y}px`,
    });

    // Pin the first frame now (before paint); start the tween next frame,
    // measured there — after whatever the commit mounted has laid out.
    pinned.pin(plan(), hostEl, followFrame);
    // The fold declares its motion until it lands (`startFold`): an owned
    // scroller keeps what the reader pressed still through it, and holds its
    // end so the rows below move up into the leavers' place — the next row
    // lands under the pointer.
    const run = startFold(
      hostEl,
      {
        // Compensates for: rollout — only a scroller not owned yet takes the
        // old hold, hanging from the row the hidden ones fold under
        // (task-1797374169-4kx109, goes at plan task 11).
        unownedHold: () => ({
          closes: disclosure.hidden.length > 0,
          anchor: unownedHangsFrom(hostEl, hiddenKeys),
        }),
      },
      (start) => {
        pinned.release();
        const planned = plan();
        const { rows: motions, follow } = planned;
        // How far the fold travels: the rows below a run move by its height.
        const distance = Math.max(
          0,
          Math.abs(follow.to - follow.from),
          ...motions.map(({ from, to }) => Math.abs(to.y - from.y)),
        );
        const { duration, easing } = foldTiming({
          // A toggle that only reveals is an opening; one that hides anything
          // folds away on the closing curve.
          opening: disclosure.hidden.length === 0,
          distance,
        });
        const timing: KeyframeAnimationOptions = {
          duration,
          easing,
          // Held at both ends until this fold is over: before its start time
          // a frame paints the first keyframe, and a hidden row's last frame
          // (folded away, the rows below slid up) holds until the commit that
          // drops it — which cancels it in the same frame.
          fill: "both",
        };
        for (const { el, from, to } of motions) {
          const anim = el.animate([rowKeyframe(from), rowKeyframe(to)], timing);
          anim.startTime = start;
          running.push(anim);
        }
        // Every row read now has its motion (or none: its path misses the
        // viewport); a row drawn later gets the slide of its place.
        const read = new WeakSet<Element>();
        for (const el of rowsOf(hostEl)) read.add(el);
        inFlight.current = {
          host: hostEl,
          start,
          timing,
          after: planned.after,
          read,
          moving: (key) => disclosure.revealed.has(key) || hiddenKeys.has(key),
          running,
        };
        // What follows the host slides with the rows: its box shrinks as the
        // hidden runs fold away and grows as the revealed ones open, in layout
        // (a later section is no row of this host, so nothing else moves it).
        if (follow.from !== follow.to) {
          const anim = hostEl.animate(
            [followFrame(follow.from), followFrame(follow.to)],
            timing,
          );
          anim.startTime = start;
          running.push(anim);
        }
        // The fold's own clock, on the host — which outlives any row a window
        // scrolls away mid-fold.
        const clock = hostEl.animate([], { duration });
        clock.startTime = start;
        running.push(clock);
        clock.onfinish = () =>
          setDisclosure((current) => (current === disclosure ? null : current));
      },
    );
    return () => {
      inFlight.current = null;
      run.end();
      for (const anim of running) anim.cancel();
      pinned.release();
      frozen.release();
    };
  }, [disclosure, hiddenKeys, hostId]);

  // Every commit while a fold slides: a row drawn after its start (a window
  // whose scroller moved mid-fold — the scroll owner keeping what the reader
  // pressed still while rows open above it) slides with the rows around it,
  // instead of standing at its final place beside rows still offset by the
  // slide (a blank band between them).
  useLayoutEffect(() => {
    const slide = inFlight.current;
    if (slide !== null) slideLateRows(slide, drawnOrder);
  });

  const fold: RowFold<T> = {
    items: drawn,
    hostProps: { "data-row-fold-host": hostId },
    rowProps: (key) => {
      markedUnder.current = disclosure;
      return { "data-row-fold": key, inert: hiddenKeys.has(key) };
    },
    chromeProps: CHROME_PROPS,
    inFlight:
      disclosure === null
        ? 0
        : disclosure.revealed.size + disclosure.hidden.length,
  };
  if (openKeys === undefined) return fold;
  return {
    ...fold,
    disclosure: (key) => ({ "aria-expanded": openKeys.has(key) }),
  };
}

/** A fold over a list that has disclosures (`openKeys` given). */
export interface RowFoldWithDisclosures<T> extends RowFold<T> {
  /**
   * The trigger of the disclosure `key` names (a key of `openKeys`, in the
   * owner's key space — a tree node's id, an attached-rows key): its
   * `aria-expanded` read from `openKeys`. A fold over a list with no
   * `openKeys` has none (tsc).
   */
  disclosure: (key: string) => RowFoldTriggerProps;
}

const CHROME_PROPS: RowFoldChromeProps = { "data-row-fold-chrome": "" };

/**
 * The host draws something, so its rows must be marked: a host with drawn
 * children of which none of its own carries `rowProps` is a column whose
 * rows were drawn without them — the fold would plan nothing and every row
 * would jump. A host drawing nothing (a window scrolled away) is fine.
 * Elements marked `aria-hidden` (a window's measuring probe, its spacers)
 * or carrying `chromeProps` (a table's column header) are not rows.
 *
 * No flaw: a renderer that places its own rows (a window, a grid) spreads
 * `rowProps` on the elements it places — no component can do it for it. A
 * plain column has `RowFoldColumn`, which spreads them itself.
 */
function assertRowsMarked(hostEl: HTMLElement): void {
  const drawsSomething = [...hostEl.children].some(
    (el) =>
      el.getAttribute("aria-hidden") !== "true" &&
      !el.hasAttribute("data-row-fold-chrome"),
  );
  if (!drawsSomething) return;
  for (const row of hostEl.querySelectorAll("[data-row-fold]"))
    if (row.closest("[data-row-fold-host]") === hostEl) return;
  throw new Error(
    `useRowFold: a fold was read but no row of its host carries rowProps (data-row-fold) — spread \`fold.rowProps(key)\` on each row's outermost element, or draw the column with RowFoldColumn`,
  );
}

/**
 * The held rows as the owner may still draw them (`UseRowFoldOptions.
 * unlisted`): a row it lists now dropped, one whose nested content it lists
 * replaced by what is left. The same array back when nothing changed.
 */
function stillUnlisted<T>(
  hidden: readonly FoldingRow<T>[],
  unlisted: (item: T) => T | null,
): readonly FoldingRow<T>[] {
  let changed = false;
  const out: FoldingRow<T>[] = [];
  for (const row of hidden) {
    const item = unlisted(row.item);
    if (item === row.item) out.push(row);
    else {
      changed = true;
      if (item !== null) out.push({ ...row, item });
    }
  }
  return changed ? out : hidden;
}

/**
 * One change of the list, read: the disclosure it is (a toggle, or a toggle's
 * reveal arriving), or none — and what is still awaited after it.
 */
function foldStep<T>({
  prevItems,
  nextItems,
  prevOpen,
  nextOpen,
  departures,
  unlisted,
  awaited,
  getKey,
  isStandIn,
}: {
  prevItems: readonly T[];
  nextItems: readonly T[];
  prevOpen: ReadonlySet<string> | undefined;
  nextOpen: ReadonlySet<string> | undefined;
  /** Whether rows only leaving fold out (`UseRowFoldOptions.query`). */
  departures: boolean;
  unlisted: ((item: T) => T | null) | undefined;
  awaited: AwaitedReveal;
  getKey: (item: T, index: number) => string;
  isStandIn: IsStandIn<T>;
}): { disclosure: RowDisclosure<T> | null; awaited: AwaitedReveal } {
  if (prefersReducedMotion())
    return { disclosure: null, awaited: NOTHING_AWAITED };
  // No disclosure moved: the change is rows leaving, or it lands as is.
  const departure = (): RowDisclosure<T> | null => {
    if (!departures) return null;
    const left = detectDeparture({ prevItems, nextItems, getKey });
    if (left === null || unlisted === undefined) return left;
    // A row moved to another of the owner's lists lands there, as it is.
    const hidden = stillUnlisted(left.hidden, unlisted);
    return hidden.length === 0 ? null : { ...left, hidden };
  };
  if (prevOpen === undefined || nextOpen === undefined)
    return { disclosure: departure(), awaited: NOTHING_AWAITED };
  if (sameKeys(prevOpen, nextOpen)) {
    const continued = detectContinuation({
      prevItems,
      nextItems,
      awaited,
      getKey,
      isStandIn,
    });
    return continued.disclosure === null
      ? { disclosure: departure(), awaited: continued.awaited }
      : continued;
  }
  const read = detectDisclosure({
    prevItems,
    nextItems,
    prevOpen,
    nextOpen,
    getKey,
  });
  // Not a toggle (a filter that moved the open set with it, live data in the
  // same commit): it lands as it is, and opens nothing to await — a search
  // holding a parent open is no reveal on its way. Toggles still awaited keep
  // waiting, unless this change closed them.
  if (read.kind === "change")
    return {
      disclosure: null,
      awaited: {
        after: new Set([...awaited.after].filter((key) => nextOpen.has(key))),
        standIns: awaited.standIns,
      },
    };
  const fresh = awaitedReveal({
    nextItems,
    prevOpen,
    nextOpen,
    revealed: read.disclosure?.revealed ?? new Set(),
    getKey,
    isStandIn,
  });
  // Earlier toggles still waiting keep waiting, unless this one closed them.
  return {
    disclosure: read.disclosure,
    awaited: {
      after: new Set([
        ...[...awaited.after].filter((key) => nextOpen.has(key)),
        ...fresh.after,
      ]),
      standIns: new Set([...awaited.standIns, ...fresh.standIns]),
    },
  };
}

const NO_STAND_INS = (): boolean => false;

/**
 * Compensates for: rollout (task-1797374169-4kx109) — asked only by the old
 * hold on a scroller the owner does not own yet; goes with it at plan task 11.
 *
 * The row the first hidden run hangs from: the nearest row before it (in
 * the host's one column) that is not folding away itself — a group's
 * header, a tree node, or, for a row leaving, the row above it. Null when
 * nothing hides or the first hidden row is not drawn (a window).
 */
function unownedHangsFrom(
  hostEl: HTMLElement,
  hiddenKeys: ReadonlySet<string>,
): Element | null {
  if (hiddenKeys.size === 0) return null;
  for (const row of hostEl.children) {
    const key = row.getAttribute("data-row-fold");
    if (key === null || !hiddenKeys.has(key)) continue;
    let prev = row.previousElementSibling;
    while (prev !== null) {
      const prevKey = prev.getAttribute("data-row-fold");
      if (prevKey !== null && !hiddenKeys.has(prevKey)) return prev;
      prev = prev.previousElementSibling;
    }
    return null;
  }
  return null;
}

function sameKeys(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a === b) return true;
  if (a.size !== b.size) return false;
  for (const key of a) if (!b.has(key)) return false;
  return true;
}

/**
 * The rows folding away, each held at its laid-out height (inline `height`,
 * content past it clipped) until the fold ends, then restored to the inline
 * values it had.
 *
 * The plan reads every height once, at the commit, and moves the rows below
 * by it; a leaving row whose own content kept moving — an open Mail bundle
 * whose members fold away as they leave with it, its lift settling — shrank
 * in layout UNDER that transform, so the rows below travelled the shrink
 * twice, overshot, and jumped back when the fold ended. Frozen, a leaving
 * row's box is what the plan measured, so nothing inside it moves the rows
 * around it.
 */
class FrozenRows {
  private prior = new Map<
    HTMLElement,
    { height: string; boxSizing: string; overflow: string }
  >();

  constructor(host: HTMLElement, hiddenKeys: ReadonlySet<string>) {
    if (hiddenKeys.size === 0) return;
    const rows = [...host.querySelectorAll<HTMLElement>("[data-row-fold]")]
      .filter(
        (el) =>
          el.closest("[data-row-fold-host]") === host &&
          hiddenKeys.has(el.dataset.rowFold!),
      )
      // Every height read before any is written: one layout.
      .map((el) => ({ el, height: el.getBoundingClientRect().height }));
    for (const { el, height } of rows) {
      const { height: h, boxSizing, overflow } = el.style;
      this.prior.set(el, { height: h, boxSizing, overflow });
      el.style.boxSizing = "border-box";
      el.style.height = `${height}px`;
      el.style.overflow = "clip";
    }
  }

  release(): void {
    for (const [el, { height, boxSizing, overflow }] of this.prior) {
      el.style.height = height;
      el.style.boxSizing = boxSizing;
      el.style.overflow = overflow;
    }
    this.prior.clear();
  }
}

/**
 * Rows (and the host's bottom margin) held at a fold's first frame through
 * inline style, each restored to the inline values it had (a sortable row's
 * own `transform`) on release.
 */
class PinnedRows {
  private prior = new Map<
    HTMLElement,
    { transform: string; clipPath: string; opacity: string }
  >();
  private host: { el: HTMLElement; marginBottom: string } | null = null;

  pin(
    { rows: motions, follow }: FoldPlan,
    hostEl: HTMLElement,
    followFrame: (y: number) => Keyframe,
  ): void {
    if (follow.from !== 0) {
      this.host = { el: hostEl, marginBottom: hostEl.style.marginBottom };
      hostEl.style.marginBottom = String(followFrame(follow.from).marginBottom);
    }
    for (const { el, from } of motions) {
      const { transform, clipPath, opacity } = el.style;
      this.prior.set(el, { transform, clipPath, opacity });
      const frame = rowKeyframe(from);
      el.style.transform = String(frame.transform);
      if (frame.clipPath !== undefined)
        el.style.clipPath = String(frame.clipPath);
      if (frame.opacity !== undefined) el.style.opacity = String(frame.opacity);
    }
  }

  release(): void {
    for (const [el, { transform, clipPath, opacity }] of this.prior) {
      el.style.transform = transform;
      el.style.clipPath = clipPath;
      el.style.opacity = opacity;
    }
    this.prior.clear();
    if (this.host !== null) {
      this.host.el.style.marginBottom = this.host.marginBottom;
      this.host = null;
    }
  }
}

/** A fold's tween in flight, as a row drawn after its start needs it. */
interface LateRowSlide {
  host: HTMLElement;
  start: number;
  timing: KeyframeAnimationOptions;
  /** `FoldPlan.after`: the slide of a row right after each row read. */
  after: FoldPlan["after"];
  /** The rows read when the tween started (each has its motion). */
  read: WeakSet<Element>;
  /** A revealed or hidden row's key: it grows or folds, never only slides. */
  moving: (key: string) => boolean;
  running: Animation[];
}

/** The host's own rows (a row of a fold host nested inside is that host's). */
function rowsOf(host: HTMLElement): HTMLElement[] {
  return [...host.querySelectorAll<HTMLElement>("[data-row-fold]")].filter(
    (el) => el.closest("[data-row-fold-host]") === host,
  );
}

/**
 * Give each row drawn since the tween started the slide of its place: the
 * slide after the nearest row before it that the plan read (in the drawn
 * order), on the tween's own clock. A row before every row read slides by
 * nothing.
 */
function slideLateRows(
  slide: LateRowSlide,
  order: ReadonlyMap<string, number>,
): void {
  let read: { index: number; key: string }[] | null = null;
  for (const el of rowsOf(slide.host)) {
    if (slide.read.has(el)) continue;
    slide.read.add(el);
    const key = el.dataset.rowFold!;
    const at = order.get(key);
    if (at === undefined || slide.moving(key)) continue;
    read ??= [...slide.after.keys()]
      .map((k) => ({ index: order.get(k) ?? -1, key: k }))
      .filter((r) => r.index >= 0)
      .sort((a, b) => a.index - b.index);
    let before: string | null = null;
    for (const r of read) {
      if (r.index >= at) break;
      before = r.key;
    }
    if (before === null) continue;
    const { from, to } = slide.after.get(before)!;
    if (from === to) continue;
    const anim = el.animate(
      [rowKeyframe({ y: from }), rowKeyframe({ y: to })],
      slide.timing,
    );
    anim.startTime = slide.start;
    slide.running.push(anim);
  }
}
