/**
 * The scroll owner's state machine, as pure functions: one position owner per
 * scroller (`research/2026-12-15-global-single-scroll-owner.md`, "End state").
 *
 * Wired by `../scroll-owner.ts` (plan task 4), on scrollers that opt in. No
 * DOM, no React: the wiring measures, this decides. The stick-to-bottom
 * follower (`useStickyScroll`) is its end mode, and the reload restore its
 * offset mode (plan task 10).
 *
 * Two entry points, split on purpose:
 *
 * - {@link step} takes an {@link Intent} — reader input or a declared
 *   navigation, the ONLY things that may change what the owner holds — and
 *   returns the next state. It never writes the offset: "reader input never
 *   writes" has no spelling.
 * - {@link reconcile} takes a {@link Frame} — one measured after-layout pass —
 *   and returns the next state and at most one write. A frame is not intent:
 *   our own writes, the browser's clamps and its scroll anchoring reach the
 *   machine only as a frame's geometry, so none of them can move the anchor or
 *   lower the end room. A scroll event no reader input explains has no signal
 *   at all; the wiring only queues a reconcile for it.
 *
 * The owner holds an anchor at rest too (the first element on screen,
 * captured when the reader's scroll settles), not only through a claim: a
 * reconcile is what makes every trigger idempotent, and with the browser's
 * scroll anchoring on (phase 1) the two agree on a first-on-screen row, so
 * the owner's correction is then under half a device pixel and writes
 * nothing. The claim ({@link holdsClaim}) only says when the browser's must
 * be off.
 *
 * `A` is the wiring's anchor reference (an `Element`, or a content key in a
 * windowed list). The machine only compares and stores it.
 *
 * Coordinates: every `top` is in CSS px from the top of the scroller's
 * viewport (its padding box top), fractional, as `getBoundingClientRect` gives
 * them. Every room bottom is in the scroller's content coordinates (what
 * `scrollTop + viewportHeight` is in).
 */

// ── Position ────────────────────────────────────────────────────────────────

/** What the owner keeps still. The scroller's offset is derived from it. */
export type ScrollPosition<A> =
  /**
   * At the top: content inserted above shows. Only for a scroller that is at
   * its start (offset 0) when the position is chosen, or asked for.
   */
  | { kind: "start" }
  /**
   * The offset the scroller has, with nothing on screen to anchor on (no
   * candidate while it is scrolled: a layout the anchor walk cannot read).
   * Nothing is written; the browser's own anchoring keeps it at rest, and the
   * next reader act or settle chooses again. Never `start`: falling back to
   * the top turned such a layout into a snap to 0 at every settle (the
   * website's iceberg, plan task 9).
   */
  | { kind: "held" }
  /** Following the end (a follower only: {@link OwnerState.follow}). */
  | { kind: "end" }
  | AnchorPosition<A>
  /** A raw offset (a reload restore), held until reader input. */
  | { kind: "offset"; px: number };

export interface AnchorPosition<A> {
  kind: "anchor";
  target: A;
  /**
   * Where `target`'s top must stay on screen. Read ONCE, from a real rect,
   * when the anchor is chosen; every correction is against it, never a
   * running `+= moved`, so a write the browser snaps to a device pixel
   * converges instead of accumulating.
   */
  wantedTop: number;
  /**
   * Who takes over once `target` is gone (a Done row leaving, a row a live
   * update removed): the nearest preceding staying element, at its distance
   * from `target` in the last frame `target` was measured (re-read every
   * frame, so content resizing between them is not replayed). Handing over
   * keeps the screen where it was; the heir gets an heir of its own at the
   * next frame (two quick Dones).
   */
  handover: { ref: A; offset: number } | null;
}

/** What {@link restore | a restore} may put back. The end is `follow`/`jump`'s. */
export type RestoredPosition<A> = Exclude<ScrollPosition<A>, { kind: "end" }>;

// ── State ───────────────────────────────────────────────────────────────────

export interface OwnerState<A> {
  position: ScrollPosition<A>;
  /** Set while the scroller follows its end (`useStickyScroll`'s successor). */
  follow: { threshold: number } | null;
  /**
   * A scroll the owner did not ask for is in flight — the reader's, a
   * declared navigation's or find's — until it settles. Nothing is written
   * meanwhile (a write would cancel a smooth scroll or fight the wheel); the
   * settle decides the next position.
   */
  drive: Drive | null;
  /**
   * The reader pressed (or acted on) the anchor. Lasts until the first frame
   * with no declared motion in which the anchor did not move, after one in
   * which it did or motion ran; or {@link PRESS_CLAIM_CAP_MS} after the press.
   */
  press: PressClaim | null;
  /**
   * The end room's bottom (content coordinates), or null: no room. Raised
   * only by what the anchor needs, lowered only by reader scroll input,
   * released when the content alone reaches past it or the reader is at the
   * top.
   */
  room: number | null;
  /**
   * The scroller as the owner last saw it (after its write, or a reader's
   * scroll): the offset it had and where its content ended. Null until the
   * first look. What bounds an anchor's keep ({@link reconcileAnchor}): room
   * undoes a clamp or makes way for content that grew, never more.
   */
  shown: Shown | null;
  /**
   * The first row on screen of a windowed region (one that registered with
   * `locate`), and its offset from the region's top, as of the last
   * reconcile. What a reader's drive keeps: see {@link reconcile}.
   */
  windowRow: WindowRow<A> | null;
}

/** The scroller at the owner's last look (content coordinates). */
export interface Shown {
  top: number;
  contentEnd: number;
}

/** A windowed row and its offset from its region's top (CSS px). */
export interface WindowRow<A> {
  ref: A;
  offset: number;
}

export interface Drive {
  why: "reader" | "navigation" | "find";
  /** The position was the end when the drive began (a follower). */
  fromEnd: boolean;
  /**
   * The reader's last scroll in this drive: how far the end was after it
   * (content streamed in since is not their displacement) and its direction.
   * Null: no reader scroll yet (a navigation that moved nothing).
   */
  last: { distance: number; movedDown: boolean } | null;
}

export interface PressClaim {
  /** `now` past which the claim ends whatever happens (the cap). */
  until: number;
  /** A frame showed the anchor moving, or declared motion running. */
  disturbed: boolean;
}

export function initialOwnerState<A>(): OwnerState<A> {
  return {
    position: { kind: "start" },
    follow: null,
    drive: null,
    press: null,
    room: null,
    shown: null,
    windowRow: null,
  };
}

// ── What the wiring measures ───────────────────────────────────────────────

export interface Geometry {
  /** As read: fractional on a zoomed or high-DPI display. */
  scrollTop: number;
  /**
   * The viewport's height from `getBoundingClientRect()` (minus borders),
   * fractional — NOT `clientHeight`, which is rounded to an integer.
   */
  viewportHeight: number;
  /** As read (an integer in browsers; includes the end room). */
  scrollHeight: number;
  /**
   * Where the scroller's in-flow content ends (content coordinates): its
   * last box's bottom, the room excluded and NOT floored at the viewport's
   * height as `scrollHeight` is — so content shorter than the viewport says
   * how much it grew.
   */
  contentEnd: number;
  /**
   * Sets the grid the engine snaps `scrollTop` to, read and written alike
   * (1 / devicePixelRatio in Chromium): an error under half a step is the
   * snap, never corrected. An engine whose `scrollTop` is whole px passes 1.
   */
  devicePixelRatio: number;
}

/** An element as seen at one moment. */
export interface Seen<A> {
  ref: A;
  top: number;
  bottom: number;
}

/** A possible anchor, with who takes over if it goes. */
export interface Candidate<A> {
  el: Seen<A>;
  /** The nearest preceding element by content key (skipping inert rows and placeholders). */
  before: Seen<A> | null;
}

/**
 * Everything the resolution chain chooses from, measured in one read. The
 * wiring fills each field it can; the machine owns the order.
 */
export interface Sight<A> {
  geometry: Geometry;
  /** The element pressed (pointer down) in this scroller, or given to `actOn`. */
  pressed: Candidate<A> | null;
  /** `document.activeElement`, if `:focus-visible` and in this scroller. */
  focusVisible: Candidate<A> | null;
  /** The opener in this scroller (its `aria-controls` trigger) of a portal the reader pressed in. */
  opener: Candidate<A> | null;
  /** The first element on screen, by content key, skipping placeholders. */
  firstOnScreen: Candidate<A> | null;
  /**
   * The scroller's content edge below its top (its top border and padding):
   * where an element with `position: sticky; top: 0` pins.
   */
  contentTop: number;
  /**
   * The head the pressed element pins with once its fold opens (collapsible's
   * `PinnedFold`, marked `PIN_HEAD_ATTR`): revealed whole, at the content edge.
   */
  pinHead: Seen<A> | null;
}

/**
 * A sight taken when the reader acted on nothing (a settle, an unfollow): no
 * press to rank first, so a stale pointer-down (a scrollbar drag) cannot
 * become the anchor.
 */
export type RestSight<A> = Omit<
  Sight<A>,
  "pressed" | "opener" | "contentTop" | "pinHead"
>;

/** Reader input and declared navigations: the only things that change intent. */
export type Intent<A> =
  /**
   * The reader acted on something in this scroller: a pointer down, an
   * `actOn(el)` gesture (⌘-wheel zoom), an activation key on the
   * focus-visible element, a press in a portal this scroller opened.
   */
  | {
      t: "act";
      sight: Sight<A>;
      now: number;
      /**
       * A press or a key on it: one clipped at the top comes down once.
       * `false` for `actOn` (a zoom around a tile, a toggle kept where it
       * is): it stays where it is on screen, clipped or not.
       */
      reveal: boolean;
    }
  /**
   * A scroll that is the reader's: one the reader-input detector explains
   * (wheel, touch, scroll keys, find, the scrollbar), and EVERY scroll the
   * owner did not write while a drive is in flight — a navigation's own
   * scroll events, momentum after the input. A navigation that moves the
   * scroller must reach `settle` with its distance known.
   */
  | { t: "reader-scroll"; geometry: Geometry; movedDown: boolean }
  /** The drive came to rest (no input or scroll for the settle window). */
  | { t: "settle"; sight: RestSight<A> }
  /**
   * The held press moved past the drag threshold: a gesture, no longer an
   * act on what it pressed — its claim ends. Held, the claim kept the pressed
   * element still ON SCREEN as the scroller moved (`viewMoved`): a finger
   * dragging a bottom sheet (translated) had its content written against the
   * drag, frame after frame (task-1797538702-36e1fl).
   */
  | { t: "drag" }
  /**
   * A navigation the reader asked for is about to move the scroller
   * (`reveal`, a fragment link) or re-lay-out what they look at.
   */
  | { t: "navigate" }
  /** Find-in-page was asked for: its scrolls are the reader's; it never resumes following. */
  | { t: "find" }
  /** The reader asked for the end (the jump-to-bottom button, a follower's `followKey`). */
  | { t: "jump" }
  /** Put back a saved position (reload restore, a persisted parked row). */
  | { t: "restore"; position: RestoredPosition<A> }
  /**
   * The scroller starts following its end: at the end (`at: "end"`), unless
   * a reload restore holds an offset — the reader left it parked there: it
   * joins that restore, parked, and follows again once the reader asks for
   * the end. `at: "here"` keeps the position the owner has (a follower that
   * was parked, mounted again after its scroller was hidden).
   */
  | { t: "follow"; threshold: number; at: "end" | "here" }
  /** It stops; a follower at its end is anchored on what is on screen. */
  | { t: "unfollow"; sight: RestSight<A> }
  /**
   * The reader works in an editable inside the scroller (reader-input's
   * `edit`). Not a scroll: it only ends a held offset (a pending reload
   * restore would pull a typing reader back to the saved offset on every
   * change), anchored on what is on screen. Anything else is kept.
   */
  | { t: "edit"; sight: RestSight<A> };

/** One after-layout pass, measured. Not intent. */
export interface Frame<A> {
  geometry: Geometry;
  /** Declared layout motion (a fold tween) runs in this frame. */
  motion: boolean;
  /**
   * The pointer that pressed is still down: a press claim waits for its
   * release — the press's effect comes at the click, which a still frame
   * before it (a button's `:active` transition ended) must not pre-empt.
   */
  held: boolean;
  now: number;
  /**
   * How far the scroller's viewport moved down the screen since the last
   * frame read (content above the scroller resizing: a header growing over
   * a list). Every top is measured from the viewport's top, so a move of the
   * scroller itself is invisible in them: a press claim reads it to keep what
   * the reader pressed where it is on SCREEN, under their pointer.
   */
  viewMoved: number;
  /** An anchor's top now, or null when it is gone (disconnected, or not drawn and not locatable). */
  topOf(ref: A): number | null;
  /**
   * The nearest preceding element of `ref` by content key (skipping inert
   * rows and placeholders), measured now: the anchor's heir, re-read every
   * frame so it is current when the anchor leaves.
   */
  precedingOf(ref: A): Seen<A> | null;
  /** Read when the anchor and its heir are both gone, or a press claim ends. */
  firstOnScreen(): Candidate<A> | null;
  /**
   * The first row on screen of a windowed region (`locate`), with its offset
   * from the region's top; null when no such row shows.
   */
  windowRow(): WindowRow<A> | null;
  /**
   * `ref`'s offset from its windowed region's top now — drawn, or placed by
   * the region (`locate`); null when it is gone.
   */
  offsetInWindow(ref: A): number | null;
}

/** The single offset write of a reconcile: applied AFTER {@link OwnerState.room}. */
export type ScrollWrite = { kind: "top"; px: number } | { kind: "end" };

export interface Reconciled<A> {
  state: OwnerState<A>;
  write: ScrollWrite | null;
}

// ── Constants ───────────────────────────────────────────────────────────────

/** A press claim's cap: a press that changes nothing on screen still lets go. */
export const PRESS_CLAIM_CAP_MS = 1000;

/**
 * 1px of slack for "already at the end": the maximum offset is not always
 * reachable to the exact pixel on a fractional layout.
 */
export const END_SLACK_PX = 1;

// ── The resolution chain ────────────────────────────────────────────────────

export type AnchorChoice<A> = {
  by: "pressed" | "focus-visible" | "opener" | "first-on-screen";
  candidate: Candidate<A>;
};

/**
 * What the reader acted on does not move. In order: the element pressed (or
 * given to `actOn`); the focus-visible element, if on screen; the opener of a
 * portal pressed in; the first element on screen. Null: nothing to anchor on
 * (an empty scroller).
 */
export function chooseAnchor<A>(
  sight: Omit<Sight<A>, "contentTop" | "pinHead">,
): AnchorChoice<A> | null {
  if (sight.pressed) return { by: "pressed", candidate: sight.pressed };
  const focus = sight.focusVisible;
  if (focus && onScreen(focus.el, sight.geometry))
    return { by: "focus-visible", candidate: focus };
  if (sight.opener) return { by: "opener", candidate: sight.opener };
  if (sight.firstOnScreen)
    return { by: "first-on-screen", candidate: sight.firstOnScreen };
  return null;
}

function onScreen<A>(el: Seen<A>, g: Geometry): boolean {
  return el.bottom > 0 && el.top < g.viewportHeight;
}

/** The anchor a candidate makes, its top read now. */
export function anchorAt<A>(candidate: Candidate<A>): AnchorPosition<A> {
  const { el, before } = candidate;
  return {
    kind: "anchor",
    target: el.ref,
    wantedTop: el.top,
    handover: before ? { ref: before.ref, offset: before.top - el.top } : null,
  };
}

/**
 * What the reader acted on while partly above the scroller's content edge
 * (where a `sticky; top: 0` box pins) comes down once, at the press, before
 * the layout the press starts: the box it pins with (`pinHead`: an opened
 * message's header, pinned by `PinnedFold`) or else itself, at that edge. A
 * head that pins once opened otherwise reaches its pinned place in steps —
 * stuck as far as its still-short section lets it, then the rest as the
 * section grows — and every step read as the anchor moving. A box taller
 * than the viewport keeps its top: nothing to reveal.
 */
function revealClipped<A>(
  at: AnchorPosition<A>,
  c: Candidate<A>,
  sight: Sight<A>,
): AnchorPosition<A> {
  const box = sight.pinHead ?? c.el;
  const edge = sight.contentTop;
  const clipped = box.top < edge && box.bottom > 0;
  if (!clipped || box.bottom - box.top > sight.geometry.viewportHeight - edge)
    return at;
  return { ...at, wantedTop: c.el.top + (edge - box.top) };
}

// ── Intent ──────────────────────────────────────────────────────────────────

/**
 * Apply reader input or a declared navigation. Returns the state only: a
 * write happens at the next {@link reconcile}, which the wiring queues after
 * every step.
 */
export function step<A>(s: OwnerState<A>, intent: Intent<A>): OwnerState<A> {
  switch (intent.t) {
    case "act": {
      // Not applied while following the end: a click on a card must not
      // park a follower.
      if (s.position.kind === "end") return s;
      const choice = chooseAnchor(intent.sight);
      if (choice === null) return s;
      const acted = choice.by !== "first-on-screen";
      const at = anchorAt(choice.candidate);
      return {
        ...s,
        position:
          acted && intent.reveal
            ? revealClipped(at, choice.candidate, intent.sight)
            : at,
        drive: null,
        press: acted
          ? { until: intent.now + PRESS_CLAIM_CAP_MS, disturbed: false }
          : null,
      };
    }
    case "reader-scroll": {
      const g = intent.geometry;
      const room = lowerRoom(s.room, g);
      const distance = distanceToEnd(g);
      // Following, with no drive in flight, a scroll that lands at the end
      // has not left it, whoever made it: the browser clamping the offset as
      // content at the end shrank (a streaming row settling shorter) moves
      // it UP, and its event — at the next rendering update — lands in the
      // window a press opened. Read as the reader's, it drove: nothing
      // written, the jump button shown, frames painted 12–37 px short of the
      // end until the settle (follower.ts at 2x, task-1797403812-hux9fg).
      // A drive's own scrolls (a navigation leaving the end) stay its own.
      if (
        s.position.kind === "end" &&
        s.drive === null &&
        distance <= END_SLACK_PX
      )
        return s;
      // Arriving at the end resumes following at once, so content streaming
      // in while the reader is still on the wheel is followed.
      if (
        s.follow &&
        s.drive?.why !== "find" &&
        intent.movedDown &&
        distance <= s.follow.threshold
      )
        return toEnd(s);
      return {
        ...s,
        room,
        shown: { top: g.scrollTop, contentEnd: g.contentEnd },
        press: null,
        drive: {
          why: s.drive?.why ?? "reader",
          fromEnd: s.drive?.fromEnd ?? s.position.kind === "end",
          last: { distance, movedDown: intent.movedDown },
        },
      };
    }
    case "settle": {
      const drive = s.drive;
      if (drive === null) return s;
      if (s.follow && drive.why !== "find" && endsFollowing(drive, s.follow))
        return toEnd(s);
      return {
        ...s,
        drive: null,
        ...capture(intent.sight, s.room, s.follow !== null),
      };
    }
    case "drag":
      return s.press === null ? s : { ...s, press: null };
    case "navigate":
    case "find":
      return {
        ...s,
        press: null,
        drive: {
          why: intent.t === "find" ? "find" : "navigation",
          fromEnd: s.drive?.fromEnd ?? s.position.kind === "end",
          last: null,
        },
      };
    case "jump":
      if (s.follow === null)
        throw new Error(
          "scroll owner: `jump` on a scroller that does not follow its end",
        );
      return toEnd(s);
    case "restore":
      return {
        ...s,
        position: intent.position,
        drive: null,
        press: null,
        room: null,
      };
    case "follow": {
      const follow = { threshold: Math.max(0, intent.threshold) };
      return intent.at === "here" || s.position.kind === "offset"
        ? { ...s, follow }
        : toEnd({ ...s, follow });
    }
    case "unfollow": {
      const next = { ...s, follow: null };
      return s.position.kind === "end"
        ? { ...next, drive: null, ...capture(intent.sight, null, false) }
        : next;
    }
    case "edit":
      return s.position.kind === "offset" && s.drive === null
        ? { ...s, ...capture(intent.sight, null, s.follow !== null) }
        : s;
  }
}

function toEnd<A>(s: OwnerState<A>): OwnerState<A> {
  return {
    ...s,
    position: { kind: "end" },
    drive: null,
    press: null,
    room: null,
  };
}

/**
 * The follower's settle rule: the margin forgives a reader heading for the
 * end who stops short of it; a reader heading away meant to leave, however
 * little they moved. A drive with no reader scroll (a navigation that moved
 * nothing) goes back to where it began.
 */
function endsFollowing(drive: Drive, follow: { threshold: number }): boolean {
  if (drive.last === null) return drive.fromEnd;
  const { distance, movedDown } = drive.last;
  return (
    distance <= END_SLACK_PX || (movedDown && distance <= follow.threshold)
  );
}

/**
 * The position a settled reader leaves: the start at the top, else the
 * chain's anchor. A follower's top is no start: its content only grows at the
 * end, and what arrives above is history paged in (a transcript's older
 * events) — the row the reader is on stays, as anywhere else.
 */
function capture<A>(
  rest: RestSight<A>,
  room: number | null,
  follower: boolean,
): Pick<OwnerState<A>, "position" | "room"> {
  const g = rest.geometry;
  const choice =
    !follower && g.scrollTop <= halfDevicePx(g)
      ? null
      : chooseAnchor({ ...rest, pressed: null, opener: null });
  if (choice === null) return { position: unanchored(g), room: null };
  return { position: anchorAt(choice.candidate), room };
}

/**
 * Where the owner stands with nothing to anchor on: the start only at the
 * top, else the offset the scroller has ({@link ScrollPosition} `held`).
 */
function unanchored<A>(g: Geometry): ScrollPosition<A> {
  return g.scrollTop <= halfDevicePx(g) ? { kind: "start" } : { kind: "held" };
}

/**
 * Reader scroll input is the one thing that lowers the room: it follows the
 * viewport's bottom up, so nothing on screen moves when it goes. At the top
 * there is nothing left to clamp.
 */
function lowerRoom(room: number | null, g: Geometry): number | null {
  if (room === null || g.scrollTop <= 0) return null;
  return Math.min(room, roomFor(g.scrollTop + g.viewportHeight, g));
}

// ── Reconcile ───────────────────────────────────────────────────────────────

/**
 * One after-layout pass: measure the anchor, derive the room and at most one
 * write. Idempotent: the same frame twice gives the same answer, and a frame
 * after our own write (snapped to a device pixel) writes nothing.
 *
 * The wiring applies `state.room` (the marker) BEFORE the write, in the same
 * pass, so the write is never clamped by an end not raised yet.
 */
export function reconcile<A>(s: OwnerState<A>, frame: Frame<A>): Reconciled<A> {
  const r = reconcileFrame(s, frame);
  const shown = {
    top: offsetLeft(r.write, frame),
    contentEnd: frame.geometry.contentEnd,
  };
  return { ...r, state: { ...r.state, shown } };
}

/** The offset a reconcile leaves: its write's, else the one it read. */
function offsetLeft<A>(write: ScrollWrite | null, frame: Frame<A>): number {
  const g = frame.geometry;
  if (write === null) return g.scrollTop;
  return write.kind === "top" ? write.px : maxScrollTop(g);
}

function reconcileFrame<A>(s: OwnerState<A>, frame: Frame<A>): Reconciled<A> {
  const g = frame.geometry;
  if (s.drive !== null) return reconcileDrive(s, s.drive, frame);
  const windowRow = frame.windowRow();
  s = s.windowRow === windowRow ? s : { ...s, windowRow };
  switch (s.position.kind) {
    case "start":
      return {
        state: { ...s, room: null },
        write: g.scrollTop > halfDevicePx(g) ? { kind: "top", px: 0 } : null,
      };
    case "end":
      return {
        state: { ...s, room: null },
        write: distanceToEnd(g) > END_SLACK_PX ? { kind: "end" } : null,
      };
    case "held":
      return {
        state: { ...s, room: keepRoom(s.room, g, g.scrollTop) },
        write: null,
      };
    case "offset": {
      const px = clamp(s.position.px, 0, maxScrollTop(g));
      return {
        state: { ...s, room: null },
        write: Math.abs(px - g.scrollTop) > halfDevicePx(g) ? top(px) : null,
      };
    }
    case "anchor":
      return reconcileAnchor(s, s.position, frame);
  }
}

/**
 * The reader's (or a navigation's) scroll is in flight: their offset is
 * theirs, never corrected — with one exception, a windowed region's rows.
 *
 * A window places its rows by `top` inside it and learns a row's real size
 * only when it first draws it — on a reader scrolling up, ABOVE what they
 * read. Every row below then moves down by the size's error, and the
 * browser's scroll anchoring cannot hold them (a change of an anchor's `top`
 * suppresses it). So while the READER drives, the first windowed row on
 * screen keeps its place: content moving it inside its region is written
 * back (offset in the region, which the reader's own scrolling never
 * changes), then the row on screen is re-read for the next frame. Not
 * during a navigation (the window's own command lands it, re-reading the
 * row it targets every frame) or find.
 */
function reconcileDrive<A>(
  s: OwnerState<A>,
  drive: Drive,
  frame: Frame<A>,
): Reconciled<A> {
  const g = frame.geometry;
  let write: ScrollWrite | null = null;
  // Not while layout motion runs (a fold): what it moves is its own tween,
  // not a measurement to compensate — and the row is re-read after it.
  const kept = drive.why === "reader" && !frame.motion ? s.windowRow : null;
  if (kept !== null) {
    const now = frame.offsetInWindow(kept.ref);
    const moved = now === null ? 0 : now - kept.offset;
    if (Math.abs(moved) > halfDevicePx(g))
      write = top(Math.max(0, g.scrollTop + moved));
  }
  return {
    state: {
      ...s,
      room: keepRoom(s.room, g, g.scrollTop),
      // Re-read every frame: the reader scrolls on, past it.
      windowRow: drive.why === "reader" ? frame.windowRow() : null,
    },
    write,
  };
}

function reconcileAnchor<A>(
  s: OwnerState<A>,
  held: AnchorPosition<A>,
  frame: Frame<A>,
): Reconciled<A> {
  const g = frame.geometry;
  // What the reader pressed stays under their pointer: while the claim
  // lasts, the scroller itself moving down the screen (a header above it
  // growing at the click) moves the wanted top up by as much, so the
  // element stays where it is on screen. At rest an anchor keeps its place
  // in the viewport, as the browser's own anchoring does.
  const position =
    s.press !== null && frame.viewMoved !== 0
      ? { ...held, wantedTop: held.wantedTop - frame.viewMoved }
      : held;
  const found = locate(position, frame);
  if (found === null) {
    // The anchor and its handover are gone: re-capture what is on screen
    // now. No write — where it should be is not known.
    const first = frame.firstOnScreen();
    const next: ScrollPosition<A> = first ? anchorAt(first) : unanchored(g);
    return {
      state: {
        ...s,
        position: next,
        press: null,
        room: keepRoom(s.room, g, g.scrollTop),
      },
      write: null,
    };
  }
  const moved = found.top - found.position.wantedTop;
  const reach = reachOf(s.shown, g);
  const desired = clamp(g.scrollTop + moved, 0, reach);
  const kept =
    desired < g.scrollTop + moved - halfDevicePx(g)
      ? {
          ...found.position,
          wantedTop: found.top - (desired - g.scrollTop),
        }
      : found.position;
  const press = pressAfter(s.press, frame, Math.abs(moved) > halfDevicePx(g));
  const writes = Math.abs(desired - g.scrollTop) > halfDevicePx(g);
  // A press anchor lasts as long as its claim; then rule 5, the first
  // element on screen. The claim ends on a frame where nothing moved, so
  // re-capturing writes nothing — but at its cap it can end mid-motion: the
  // tops on screen were read before this frame's write, so the pressed
  // element stays the anchor (without its claim) until the next settle.
  const first =
    s.press !== null && press === null && !writes
      ? frame.firstOnScreen()
      : null;
  return {
    state: {
      ...s,
      position: first ? anchorAt(first) : withHeir(kept, found.top, frame),
      press,
      room: frame.motion
        ? holdRoomThroughMotion(s.room, desired, g)
        : raiseRoom(keepRoom(s.room, g, desired), desired, g),
    },
    write: writes ? top(desired) : null,
  };
}

/**
 * How far keeping an anchor may scroll: the content's end (room included),
 * the offset the scroller had at the last look (a clamp undone), or that
 * offset plus what the content grew since (content above the anchor grew:
 * Mail's thread, too short to scroll, unfolding the history above the "…"
 * it keeps). Never further: an anchor moved down while the content did not
 * grow was moved by a layout laid out against the viewport — a `fill`
 * pane's column, exactly the viewport's height, its composer docked at the
 * bottom, a fold in the composer giving its height to the transcript above.
 * Room there would lift the whole column off the bottom; the anchor moves
 * with its layout and is kept from where it lands. Unbounded before the
 * first look.
 */
function reachOf(shown: Shown | null, g: Geometry): number {
  if (shown === null) return Number.POSITIVE_INFINITY;
  const grown = Math.max(0, g.contentEnd - shown.contentEnd);
  return Math.max(maxScrollTop(g), g.scrollTop, shown.top + grown);
}

/** The anchor's top now, through its handover once it is gone. */
function locate<A>(
  position: AnchorPosition<A>,
  frame: Frame<A>,
): { position: AnchorPosition<A>; top: number } | null {
  const top = frame.topOf(position.target);
  if (top !== null) return { position, top };
  const { handover } = position;
  if (handover === null) return null;
  const heir = frame.topOf(handover.ref);
  if (heir === null) return null;
  return {
    position: {
      kind: "anchor",
      target: handover.ref,
      wantedTop: position.wantedTop + handover.offset,
      handover: null,
    },
    top: heir,
  };
}

/** The anchor with its heir as measured in this frame. */
function withHeir<A>(
  position: AnchorPosition<A>,
  top: number,
  frame: Frame<A>,
): AnchorPosition<A> {
  const heir = frame.precedingOf(position.target);
  return {
    ...position,
    handover: heir ? { ref: heir.ref, offset: heir.top - top } : null,
  };
}

/**
 * The press claim after a frame: it ends at the first frame with no declared
 * motion in which the anchor did not move — once one showed motion or a move
 * (a press is followed by its effect a few frames later, at the click) and
 * the pointer is up (the click comes at the release: the pressed button's
 * own `:active` transition is motion that ends before it) — or at its cap.
 */
function pressAfter(
  press: PressClaim | null,
  frame: { motion: boolean; held: boolean; now: number },
  moved: boolean,
): PressClaim | null {
  if (press === null || frame.now >= press.until) return null;
  if (frame.motion || moved)
    return press.disturbed ? press : { ...press, disturbed: true };
  if (frame.held) return press;
  return press.disturbed ? null : press;
}

/**
 * The room survives a frame unless the content alone reaches past it or the
 * scroller is (about to be) at the top. Never lowered here.
 */
function keepRoom(
  room: number | null,
  g: Geometry,
  nextTop: number,
): number | null {
  if (room === null) return null;
  if (nextTop <= 0 || g.scrollHeight > room + 1) return null;
  return room;
}

/** Raised, never lowered, to what `desired` needs; never at the top. */
function raiseRoom(
  room: number | null,
  desired: number,
  g: Geometry,
): number | null {
  if (desired <= 0) return room;
  // The offset is already there (no write): the scroller holds it as it is.
  // Raising here would leave a pixel of room, and the browser's anchoring
  // off, at the end of every scroller the reader rests at.
  if (Math.abs(desired - g.scrollTop) <= halfDevicePx(g)) return room;
  const needed = desired + g.viewportHeight;
  // `scrollHeight` is rounded: the content's real end can be up to a pixel
  // short of it.
  if (needed <= (room ?? g.scrollHeight) - 1) return room;
  return Math.max(room ?? 0, roomFor(needed, g));
}

/**
 * While layout motion runs (a fold's tween), content may shrink in the NEXT
 * frame's layout, before any reconcile can see it: the offset would clamp
 * for a frame and everything on screen jump. So the room covers the
 * viewport's bottom (or what the anchor needs, if further) for as long as the
 * motion runs, whether or not the content reaches past it — never released
 * meanwhile (the content still reaches past it until the shrink lands). Not
 * at the top: an offset of 0 cannot clamp. After the motion, the usual rules:
 * released once the content reaches past it, lowered by the reader.
 */
function holdRoomThroughMotion(
  room: number | null,
  desired: number,
  g: Geometry,
): number | null {
  const offset = Math.max(desired, g.scrollTop);
  if (offset <= 0) return room;
  return Math.max(room ?? 0, roomFor(offset + g.viewportHeight, g));
}

/** A room bottom covering `bottom`: snapped up to a device pixel, plus one. */
function roomFor(bottom: number, g: Geometry): number {
  return snapUp(bottom, g.devicePixelRatio) + 1;
}

// ── After a write ───────────────────────────────────────────────────────────

/** What the wiring reads right after applying a reconcile's `top` write. */
export interface WriteSeen {
  /** The offset before the write. */
  before: number;
  /** How far the offset actually moved (after − before; clamps included). */
  applied: number;
  /** The anchor's top in the frame the write was decided on. */
  topBefore: number;
  /** The anchor's top right after the write, or null when it is gone. */
  topAfter: number | null;
  geometry: Geometry;
}

export interface WriteChecked<A> {
  state: OwnerState<A>;
  /**
   * Write the offset once more, to this: the content goes where the pinned
   * anchor went. Null: the write stands.
   */
  rewrite: number | null;
}

/**
 * A correction is never repeated. A write moves the content by `applied`; an
 * anchor in the flow moves with it, back onto its wanted top. One that does
 * not follow — pinned (a sticky header that is stuck: scrolling moves
 * everything but it), or fixed — would be "corrected" again by the same
 * amount at every frame, sliding the content under it forever. So:
 *
 * - it followed (within half a device pixel): nothing to do;
 * - it followed less than half of the write: it is pinned, and its move was
 *   its pin engaging (a header pressed partly above its scroller, opened,
 *   pins down to the scroller's top). No offset brings it back, so the
 *   content goes where it went instead: the offset moves the other way by
 *   the same amount, and the anchor lands in the flow where it is pinned —
 *   the body it opened starts under it, not behind it;
 * - it followed most of it but not all (a clamp, a pin releasing mid-way):
 *   keep the write, and keep the anchor where it now is.
 *
 * Either way the wanted top becomes what the write could reach, so the next
 * frame writes only for a NEW move. Not part of {@link reconcile}: whether
 * the anchor follows the offset is only known once the offset moved.
 */
export function afterWrite<A>(
  s: OwnerState<A>,
  seen: WriteSeen,
): WriteChecked<A> {
  const half = halfDevicePx(seen.geometry);
  if (
    s.position.kind !== "anchor" ||
    seen.topAfter === null ||
    Math.abs(seen.applied) <= half
  )
    return { state: s, rewrite: null };
  const followed = seen.topBefore - seen.topAfter;
  if (Math.abs(followed - seen.applied) <= half)
    return { state: s, rewrite: null };
  const pinned = Math.abs(followed) < Math.abs(seen.applied) / 2;
  const rewrite = pinned ? Math.max(0, seen.before - seen.applied) : null;
  return {
    state: {
      ...s,
      position: { ...s.position, wantedTop: seen.topAfter },
      // What the write reached: a clamp can leave it short of what was asked.
      shown: {
        top: rewrite ?? seen.before + seen.applied,
        contentEnd: seen.geometry.contentEnd,
      },
    },
    rewrite,
  };
}

// ── Readings ────────────────────────────────────────────────────────────────

/**
 * Phase 1: the browser's scroll anchoring is on at rest, and off
 * (`overflow-anchor: none`) only while the owner holds a claim — a pressed
 * anchor through its motion, end room, an offset restore, the end.
 */
export function holdsClaim<A>(s: OwnerState<A>): boolean {
  if (s.room !== null) return true;
  if (s.drive !== null) return false;
  return (
    s.press !== null ||
    s.position.kind === "end" ||
    s.position.kind === "offset"
  );
}

/** The follower's three modes, as `useStickyScroll` names them. */
export type FollowMode = "following" | "driving" | "anchored";

export function followModeOf<A>(s: OwnerState<A>): FollowMode {
  if (s.drive !== null) return "driving";
  return s.position.kind === "end" ? "following" : "anchored";
}

/** How far the content's end is below the viewport's bottom (px; 0 at the end). */
export function distanceToEnd(g: Geometry): number {
  return Math.max(0, g.scrollHeight - g.scrollTop - g.viewportHeight);
}

function maxScrollTop(g: Geometry): number {
  return Math.max(0, g.scrollHeight - g.viewportHeight);
}

/**
 * Half a device pixel: a smaller error is the browser snapping our write, and
 * correcting it would write the same pixel again forever.
 */
export function halfDevicePx(g: Geometry): number {
  return 0.5 / g.devicePixelRatio;
}

/** Up to the next device pixel, forgiving float noise (858.84 * 2). */
function snapUp(px: number, dpr: number): number {
  return Math.ceil(px * dpr - 1e-6) / dpr;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

function top(px: number): ScrollWrite {
  return { kind: "top", px };
}
