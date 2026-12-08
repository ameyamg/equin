import { revealElement } from "@plugins/primitives/plugins/dom/plugins/scroll-reveal/web";
import type { ReactNode } from "react";

// What the measured exhibits of this plugin share: the probes they measure
// with, the hosts they stand surfaces in, and the assertion helpers. Every
// assertion is a distance in px between two marked boxes, so none depends on
// how a part produces its place.

/**
 * A measured text box: fills its cell, so its left edge is where text starts.
 * A zero-size `<id>-probe` stands on that same edge, for an assertion that
 * compares two left edges (`at(other, 0, "<id>-probe")`).
 */
export function Fills({ id, children }: { id: string; children: ReactNode }) {
  return (
    <span className="flex w-full min-w-0">
      <span data-geo={`${id}-probe`} className="h-0 w-0 shrink-0" />
      <span data-geo={id} className="block min-w-0 flex-1 truncate">
        {children}
      </span>
    </span>
  );
}

/** A zero-size probe at the START of a box's content. */
export function Probe({ id }: { id: string }) {
  return <span data-geo={id} className="block h-0 w-0" />;
}

/** A zero-size probe at the END of a box's content (its left is that edge). */
export function EndProbe({ id }: { id: string }) {
  return <span data-geo={id} className="ml-auto block h-0 w-0" />;
}

/** A filler block, to give a scroller something to scroll. */
export function Tall({ px }: { px: number }) {
  return <div aria-hidden="true" style={{ height: px }} />;
}

/**
 * Scrolls itself into view when the exhibit mounts. Placed after tall
 * content, it puts the fixture in a scrolled state before it is measured (a
 * sticky child pinned, a bar still in place).
 */
export function Reveal() {
  return (
    <span
      aria-hidden="true"
      ref={(el) => {
        revealElement(el);
        // Again two frames on: content that sizes itself after mount (a
        // windowed list, once it has found its scroller) has its height then.
        requestAnimationFrame(() =>
          requestAnimationFrame(() => revealElement(el)),
        );
      }}
    />
  );
}

/**
 * The stage of a panel exhibit: a zero-size probe at the panel's edge
 * (`origin`), then the panel. With `height`, the panel is bounded, so its
 * body scrolls.
 */
export function PanelStage({
  height,
  bare = false,
  children,
}: {
  height?: number;
  /** No `origin` probe: for a region exhibit, where every marked box is judged. */
  bare?: boolean;
  children: ReactNode;
}) {
  return (
    <div>
      {bare ? null : <Probe id="origin" />}
      <div
        className="bg-popover text-popover-foreground"
        style={height === undefined ? undefined : { height }}
      >
        {children}
      </div>
    </div>
  );
}

/**
 * The stage of a pane exhibit: what a `PaneChrome` root gives a pane's body —
 * a bounded height and the pane edge published as `--pane-inset`. `origin` is
 * a zero-size probe at the pane's top-left corner, `stage-end` one directly
 * under its bottom edge.
 */
export function PaneStage({
  height = 320,
  bare = false,
  children,
}: {
  height?: number;
  /** No `origin` probe: for a region exhibit, where every marked box is judged. */
  bare?: boolean;
  children: ReactNode;
}) {
  return (
    <div>
      {bare ? null : <Probe id="origin" />}
      <div
        className="bg-background [--pane-inset:var(--document-pad-x)] part-owed-floor"
        style={{ height }}
      >
        {children}
      </div>
      {bare ? null : <Probe id="stage-end" />}
    </div>
  );
}

/** `slot` starts `gap` px right of `after` (default: the surface's edge). */
export function at(slot: string, gap: number, after = "origin") {
  return { kind: "leftPack", after, slot, gap } as const;
}

/** `slot` starts `gap` px below `after`'s bottom. */
export function below(slot: string, gap: number, after = "origin") {
  return { kind: "topPack", after, slot, gap } as const;
}

/** `slot`'s bottom edge is where the zero-size `under` probe stands. */
export function bottomAt(slot: string, under: string) {
  return { kind: "topPack", after: slot, slot: under, gap: 0 } as const;
}

/** `slot`'s right edge is where the zero-size `end` probe stands. */
export function endsAt(slot: string, end: string) {
  return { kind: "leftPack", after: slot, slot: end, gap: 0 } as const;
}

export const DIMS = {
  contentLen: "short",
  withMeta: false,
  state: "idle",
} as const;
