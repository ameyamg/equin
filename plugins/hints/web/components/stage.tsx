import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { afterLayout } from "@plugins/primitives/plugins/dom/plugins/after-layout/web";
import { Placed } from "@plugins/primitives/plugins/css/plugins/coords/web";
import {
  Halo as RoomHalo,
  type HaloSpread,
} from "@plugins/primitives/plugins/css/plugins/halo/web";
import { growClass } from "@plugins/primitives/plugins/css/plugins/grow/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import {
  layoutHeightPx,
  layoutWidthPx,
  useResizeObserver,
} from "@plugins/primitives/plugins/dom/plugins/element-size/web";
import type { HintPlacement } from "../../core";
import {
  centerCard,
  placeCard,
  sideOrder,
  type Point,
  type Size,
} from "../internal/placement";
import { keepInside, type HintRect } from "../internal/rect";
import "./hints.css";
import { defineScriptVar } from "@plugins/primitives/plugins/css/plugins/script-var/web";

/** A box the stage draws around: a rect in the frame's coordinates and its corner radius. */
export interface StageBox {
  /**
   * What the box is on (the anchor's key). A piece glides to a box with a new
   * id (the next step, another tip) and follows one with the same id exactly
   * (the anchor scrolling, or shifting with the layout).
   */
  readonly id: string;
  readonly rect: HintRect;
  readonly radius: number;
}

/**
 * The spotlight: `off`; `cover` (the welcome: a full scrim, no hole);
 * `hole` (a dim scrim with a ringed cut-out on `box`); `ring` (only the ring).
 */
export type StageSpot =
  | { readonly mode: "off" }
  | { readonly mode: "cover" }
  | { readonly mode: "hole" | "ring"; readonly box: StageBox };

export interface StageCard {
  /**
   * `step` (a tour step: wider, dots and ×), `tip` (narrower, Got it) or
   * `caption` (a highlight's label: compact, click-through, nothing to press).
   */
  readonly variant: "step" | "tip" | "caption";
  /** What the card sits beside; `null` centers it in the frame. */
  readonly target: StageBox | null;
  readonly placement: HintPlacement;
  readonly content: ReactNode;
}

export interface StageToast {
  /** Identity of one showing: a new id re-shows it. */
  readonly id: number;
  readonly content: ReactNode;
}

/**
 * Everything the stage draws, as data. The host derives it from the engine's
 * state; the stage keeps one element per piece and moves it, so going from any
 * scene to any other is animated by construction.
 */
export interface StageScene {
  readonly spot: StageSpot;
  /** Rings without a scrim: a tip's target, a step's cue. */
  readonly halos: readonly StageBox[];
  readonly card: StageCard | null;
  readonly welcome: ReactNode | null;
  readonly toast: StageToast | null;
}

export const EMPTY_SCENE: StageScene = {
  spot: { mode: "off" },
  halos: [],
  card: null,
  welcome: null,
  toast: null,
};

/** How many halos the stage keeps mounted (a tip's anchor, a step's cue). */
const HALO_SLOTS = 2;

/** How long a piece glides to a new target — `--hint-glide`'s duration in hints.css. */
const GLIDE_MS = 450;

/**
 * How far the spotlight's and a halo's ring line reaches outside their box —
 * `--hint-ring`, the line's width in hints.css. The stage clips at its frame
 * (the window), so it draws every ringed box at least this far inside it
 * ({@link ringedBox}): a target flush with the window's edge (the tab strip,
 * the action bar) keeps its whole ring, whoever declared the step or tip.
 */
const RING_PX = 2 satisfies HaloSpread;

/** How far a halo's pulse reaches beyond its ring line, fading out. Laid out
 *  round the halo's box (css/halo), so it is drawn in room the halo owns; the
 *  frame may still cut it at the window's edge (only the line is kept in). */
const PULSE_PX = 12 satisfies HaloSpread;

/** `GLIDE_MS` for hints.css: read only by `.hint-stage`'s own `--hint-glide`. */
const hintGlideMsVar = defineScriptVar({
  name: "--hint-glide-ms",
  reach: "self",
});

/** `RING_PX` for hints.css: the ring line's width. */
const hintRingVar = defineScriptVar({
  name: "--hint-ring",
  reach: "subtree",
  why: "the stage's spotlight (.hint-spot) draws its ring line with it",
});

/**
 * Where a ringed piece is drawn: its box kept {@link RING_PX} inside the
 * frame, so the ring line around it is never cut by the window's edge. Only
 * the soft light beyond the line (the glow, the halo's fading pulse) may
 * leave the frame. An unmeasured frame (the first render) draws the box as
 * given, and so does a target wholly off screen (a step's anchor scrolled
 * away): kept inside, it would collapse to a lit sliver at the window's edge.
 */
function ringedBox(box: StageBox, frame: Size): StageBox {
  if (frame.width === 0 || frame.height === 0) return box;
  const rect = keepInside(box.rect, frame, RING_PX);
  if (rect.width === 0 || rect.height === 0) return box;
  return { ...box, rect };
}

/**
 * Draws a {@link StageScene} filling its positioned parent (the viewport, via
 * the host's overlay; a framed box in an exhibit). Click-through except the
 * cards (a caption too is click-through) and, during the welcome, the scrim.
 */
export function HintStage({ scene }: { scene: StageScene }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const frame = useMeasuredSize(frameRef, true);
  return (
    <div
      ref={frameRef}
      className="hint-stage"
      style={{
        ...hintGlideMsVar.style(`${GLIDE_MS}ms`),
        ...hintRingVar.style(`${RING_PX}px`),
      }}
    >
      <Spot spot={scene.spot} frame={frame} />
      {scene.spot.mode === "cover" && <div className="hint-blocker" />}
      {Array.from({ length: HALO_SLOTS }, (_, i) => (
        <Halo key={i} box={scene.halos[i] ?? null} frame={frame} />
      ))}
      <Card card={scene.card} frame={frame} />
      <Welcome content={scene.welcome} />
      <Toast toast={scene.toast} />
    </div>
  );
}

function Spot({ spot, frame }: { spot: StageSpot; frame: Size }) {
  const last = useLatest(
    spot.mode === "hole" || spot.mode === "ring" ? spot.box : null,
  );
  // The cover is a hole of no size at the frame's center, so the first step
  // opens it out onto its target.
  const box: StageBox =
    spot.mode === "cover" || last === null
      ? {
          id: "center",
          rect: {
            x: frame.width / 2,
            y: frame.height / 2,
            width: 0,
            height: 0,
          },
          radius: 0,
        }
      : ringedBox(last, frame);
  const follow = useFollow(box.id);
  return (
    <Placed
      decorative
      data-mode={spot.mode}
      data-follow={follow}
      className="hint-spot"
      x={{ start: box.rect.x, size: box.rect.width }}
      y={{ start: box.rect.y, size: box.rect.height }}
      style={spot.mode === "cover" ? undefined : { borderRadius: box.radius }}
    />
  );
}

/**
 * A halo the stage draws around a target it does not contain: an empty box of
 * the target's size, kept inside the frame ({@link ringedBox}), in two halos
 * (css/halo) — the solid {@link RING_PX} ring, then the pulse fading out
 * {@link PULSE_PX} beyond it. The halos' room is laid out round the box, so
 * the piece is placed that much further out on every side.
 */
function Halo({ box, frame }: { box: StageBox | null; frame: Size }) {
  const latest = useLatest(box);
  const follow = useFollow(latest?.id ?? null);
  if (latest === null) return null;
  const last = ringedBox(latest, frame);
  const room = RING_PX + PULSE_PX;
  return (
    <Placed
      decorative
      data-on={box !== null}
      data-follow={follow}
      className="hint-halo"
      x={{ start: last.rect.x - room, size: last.rect.width + 2 * room }}
      y={{ start: last.rect.y - room, size: last.rect.height + 2 * room }}
    >
      <RoomHalo
        spread={PULSE_PX}
        // Only while shown: a hidden halo stays mounted (faded out), and a
        // shown one starts its pulse from the ring.
        pulse={box !== null}
        childRadius={{ px: last.radius + RING_PX }}
        className="hint-halo-room size-full"
        ringClassName={cn("hint-halo-pulse")}
      >
        <RoomHalo
          spread={RING_PX}
          childRadius={{ px: last.radius }}
          className={cn("hint-halo-room", growClass())}
          ringClassName={cn("hint-halo-ring")}
        >
          <span className={growClass()} />
        </RoomHalo>
      </RoomHalo>
    </Placed>
  );
}

function Card({ card, frame }: { card: StageCard | null; frame: Size }) {
  const shown = useLatest(card);
  const ref = useRef<HTMLDivElement>(null);
  const size = useMeasuredSize(ref, shown !== null);
  const on = card !== null;
  const snap = useSnapOnEnter(on);
  const follow = useFollow(shown?.target?.id ?? null);
  if (shown === null) return null;
  const at: Point = shown.target
    ? placeCard(shown.target.rect, size, frame, sideOrder(shown.placement))
    : centerCard(size, frame);
  return (
    <Placed
      ref={ref}
      role={shown.variant === "caption" ? "status" : "dialog"}
      aria-hidden={!on}
      inert={!on}
      data-on={on}
      data-follow={snap || follow}
      data-variant={shown.variant}
      className="hint-card"
      x={{ start: at.x }}
      y={{ start: at.y }}
    >
      {shown.content}
    </Placed>
  );
}

function Welcome({ content }: { content: ReactNode | null }) {
  const shown = useLatest(content);
  if (shown === null) return null;
  const on = content !== null;
  return (
    <div
      role="dialog"
      aria-modal={on}
      aria-hidden={!on}
      inert={!on}
      data-on={on}
      className="hint-welcome"
    >
      {shown}
    </div>
  );
}

function Toast({ toast }: { toast: StageToast | null }) {
  const shown = useLatest(toast);
  if (shown === null) return null;
  return (
    <div role="status" data-on={toast !== null} className="hint-toast">
      {shown.content}
    </div>
  );
}

/**
 * The last non-null value: what a piece keeps drawing while it fades out, so
 * leaving is a transition too rather than a cut.
 */
function useLatest<T>(value: T | null): T | null {
  const [last, setLast] = useState<T | null>(value);
  if (value !== null && value !== last) setLast(value);
  return value ?? last;
}

/**
 * True while a piece tracks the same target it already sits on, so its moves
 * are the target's own (a scroll, a layout shift) and must land the same frame
 * — a glide would trail the element and only catch up once it stops. False
 * for one glide after the target changes, so moving to the next step or tip
 * is animated.
 */
function useFollow(id: string | null): boolean {
  const [shownId, setShownId] = useState(id);
  const [gliding, setGliding] = useState(false);
  if (id !== shownId) {
    setShownId(id);
    setGliding(true);
  }
  useEffect(() => {
    if (!gliding) return;
    // The glide's lifetime — one timer per target change, not a poll.
    const timer = setTimeout(() => setGliding(false), GLIDE_MS);
    return () => clearTimeout(timer);
  }, [gliding, shownId]);
  return !gliding;
}

/**
 * True for the first frame a piece is shown: it lands in place instead of
 * gliding from wherever it was when it last left.
 */
function useSnapOnEnter(on: boolean): boolean {
  const [wasOn, setWasOn] = useState(on);
  const entering = on && !wasOn;
  useEffect(() => {
    if (!entering) return;
    // One frame after the first paint at the new place: from then on, moves glide.
    const frame = requestAnimationFrame(() => setWasOn(true));
    return () => cancelAnimationFrame(frame);
  }, [entering]);
  if (!on && wasOn) setWasOn(false);
  return entering;
}

/**
 * An element's layout size (transforms excluded), measured in the
 * after-layout phase of every frame a render of its owner commits in (so new
 * content is placed at its new size in that same frame, before paint), and on
 * every other resize — a font landing, the viewport — in the next frame's.
 * Never read on React's commit path: a layout effect reading it after every
 * render forced a style recalc of the page inside unrelated commits (a
 * desktop window opening its app, report-1796753241-dkazgn). The write the
 * phase returns commits only when the size changed.
 */
function useMeasuredSize(
  ref: React.RefObject<HTMLElement | null>,
  /** Whether the element is rendered now: its mounting is when the observer
   *  starts watching it. */
  rendered: boolean,
): Size {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  // The size last written, read by the phase: an unchanged size returns no
  // write, so the commit it would cause cannot queue the read again.
  const held = useRef(size);
  const read = () => {
    const el = ref.current;
    if (!el) return;
    const next = { width: layoutWidthPx(el), height: layoutHeightPx(el) };
    const prev = held.current;
    if (prev.width === next.width && prev.height === next.height) return;
    held.current = next;
    return () => setSize(next);
  };
  useLayoutEffect(() => afterLayout(read, () => ref.current));
  useResizeObserver(
    () => ref.current,
    () => read()?.(),
    { deps: [rendered] },
  );
  return size;
}
