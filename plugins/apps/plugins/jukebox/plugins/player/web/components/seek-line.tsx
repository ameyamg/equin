import {
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import {
  useYouTubePlayerState,
  useYouTubePlayhead,
  type YouTubePlayerController,
} from "@plugins/integrations/plugins/youtube/web";
import {
  Placed,
  pct,
} from "@plugins/primitives/plugins/css/plugins/coords/web";
import { paintClass } from "@plugins/primitives/plugins/css/plugins/badge/core";
import { Badge } from "@plugins/primitives/plugins/css/plugins/badge/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import {
  formatElapsed,
  useNow,
} from "@plugins/primitives/plugins/relative-time/web";
import { positionAt, type ActivePlayer } from "../../core";

/** Where the song is, as the bar draws it; `seek` null where it only shows. */
interface SongPosition {
  readonly at: number;
  readonly length: number;
  readonly seek: ((seconds: number) => void) | null;
}

/**
 * Where the song is (null: not known — no song, the video still loading, no
 * length reported), handed to `children`. On the page playing it, read from
 * its player every frame, and seekable; on another page while one plays
 * elsewhere, the shared playback's position (the playing page's report plus
 * the time since), read-only.
 */
export function SongPositionOf({
  controller,
  elsewhere,
  children,
}: {
  /** This page's player, when this page plays. */
  controller: YouTubePlayerController | null;
  /** The page playing elsewhere, when another one does. */
  elsewhere: ActivePlayer | null;
  children: (position: SongPosition | null) => ReactNode;
}): ReactNode {
  if (elsewhere !== null && elsewhere.playing)
    return <Elsewhere active={elsewhere}>{children}</Elsewhere>;
  if (controller !== null)
    return <Here controller={controller}>{children}</Here>;
  return children(null);
}

function Here({
  controller,
  children,
}: {
  controller: YouTubePlayerController;
  children: (position: SongPosition | null) => ReactNode;
}): ReactNode {
  const state = useYouTubePlayerState(controller);
  const ready = state.kind === "ready";
  const at = useYouTubePlayhead(controller, ready);
  const length =
    ready && state.duration !== null && state.duration > 0
      ? state.duration
      : null;
  return children(
    at === null || length === null
      ? null
      : { at, length, seek: (seconds) => controller.seek(seconds) },
  );
}

/** The shared position moves by itself while playing: an on-screen clock. */
const ELSEWHERE_TICK_MS = 500;

function Elsewhere({
  active,
  children,
}: {
  active: ActivePlayer;
  children: (position: SongPosition | null) => ReactNode;
}): ReactNode {
  const now = useNow(ELSEWHERE_TICK_MS);
  const length = active.position.duration;
  return children(
    length === null
      ? null
      : {
          at: Math.min(length, positionAt(active, now)),
          length,
          seek: null,
        },
  );
}

/** "0:21 / 2:44" — where the song is, in the bar's caption. */
export function SongClock({
  position,
}: {
  position: SongPosition | null;
}): ReactNode {
  if (position === null) return null;
  return (
    <span className="tabular-nums">
      {` · ${formatElapsed(position.at * 1000)} / ${formatElapsed(position.length * 1000)}`}
    </span>
  );
}

/** The time bubble: the page's ink on its ground, as a tooltip is drawn. */
const tipPaint = paintClass("bg-foreground text-background");

/** A keyboard step along the line, in seconds. */
const KEY_STEP_SECONDS = 5;
/** The line's hit band, centred on the bar's top edge (px). */
const HIT_PX = 14;

/**
 * The player band's top line: where the song is, the played part filled. It
 * sits on the band's top edge (its host is the `relative` band), so the band
 * keeps its height. Where it seeks, the pointer over it thickens it into the
 * accent with a knob and the time under the pointer in a bubble; a press seeks
 * there and drags (the pointer captured), and ← → step 5 s. Not known yet, an
 * empty line that takes no input.
 */
export function SeekLine({
  position,
}: {
  position: SongPosition | null;
}): ReactNode {
  const [hover, setHover] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const seek = position?.seek ?? null;
  const live = position !== null && seek !== null;
  const active = live && (hover !== null || dragging);
  // Dragging, the line follows the pointer rather than the player's catch-up.
  const fraction =
    position === null
      ? 0
      : dragging && hover !== null
        ? hover
        : Math.min(1, position.at / position.length);

  const fractionAt = (e: PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return r.width > 0
      ? Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
      : 0;
  };
  const seekTo = (f: number) => {
    if (position !== null && seek !== null) seek(f * position.length);
  };

  return (
    <Placed
      x="fill"
      y={{ center: 0, size: HIT_PX }}
      role="slider"
      aria-label="Seek"
      aria-valuemin={0}
      aria-valuemax={position === null ? 0 : Math.round(position.length)}
      aria-valuenow={position === null ? 0 : Math.round(position.at)}
      aria-valuetext={
        position === null
          ? "Not playing"
          : `${formatElapsed(position.at * 1000)} of ${formatElapsed(position.length * 1000)}`
      }
      aria-disabled={!live}
      tabIndex={live ? 0 : -1}
      className={cn("touch-none", live ? "cursor-pointer" : "cursor-default")}
      onPointerMove={(e: PointerEvent<HTMLElement>) => {
        if (!live) return;
        const f = fractionAt(e);
        setHover(f);
        if (dragging) seekTo(f);
      }}
      onPointerLeave={() => {
        if (!dragging) setHover(null);
      }}
      onPointerDown={(e: PointerEvent<HTMLElement>) => {
        if (!live || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const f = fractionAt(e);
        setDragging(true);
        setHover(f);
        seekTo(f);
      }}
      onLostPointerCapture={() => {
        setDragging(false);
        setHover(null);
      }}
      onKeyDown={(e: KeyboardEvent<HTMLElement>) => {
        if (position === null || seek === null) return;
        const step =
          e.key === "ArrowRight"
            ? KEY_STEP_SECONDS
            : e.key === "ArrowLeft"
              ? -KEY_STEP_SECONDS
              : null;
        if (step === null) return;
        e.preventDefault();
        seek(Math.min(position.length, Math.max(0, position.at + step)));
      }}
    >
      <Placed
        x="fill"
        y={{ center: "50%", size: active ? 4 : 2 }}
        layer="base"
        decorative
        className="bg-border transition-[height] duration-100"
      >
        <Placed
          x={{ start: 0, size: pct(fraction) }}
          y="fill"
          layer="base"
          className={active ? "bg-primary" : "bg-muted-foreground"}
        />
      </Placed>
      {active ? (
        <Placed
          x={{ center: pct(fraction), size: 12 }}
          y={{ center: "50%", size: 12 }}
          decorative
          className="rounded-full bg-foreground"
        />
      ) : null}
      {active && hover !== null && position !== null ? (
        <Placed x={{ center: pct(hover) }} y={{ end: HIT_PX + 2 }} decorative>
          <Badge colorClass={tipPaint}>
            {formatElapsed(hover * position.length * 1000)}
          </Badge>
        </Placed>
      ) : null}
    </Placed>
  );
}
