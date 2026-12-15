import {
  arrowDirection,
  nearestInDirection,
  stepInOrder,
  type FocusKey,
  type Rect,
  type Step,
} from "@plugins/primitives/plugins/dom/plugins/focus-group/core";
import { runActivation } from "@plugins/primitives/plugins/link-gesture/core";
import { gestureOf } from "@plugins/primitives/plugins/link-gesture/web";
import { focusElement } from "@plugins/primitives/plugins/dom/plugins/scroll-reveal/web";
import type { KeyboardEvent } from "react";
import {
  indexIn,
  setWanted,
  unitsOf,
  windowOf,
  walkOf,
  type GroupNode,
  type StopActions,
  type StopId,
  type WalkEntry,
} from "./group";

/** An arrow with a modifier is someone else's (a segment's Shift+↓, the
 *  browser's ⌥←): the walk takes plain keys only. */
function plain(e: KeyboardEvent): boolean {
  return !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey;
}

/** Whether a keydown is a stop's own: pressed ON the stop (never a control
 *  inside it — a rename field, an action button), not taken by an inner
 *  handler, not part of an IME composition. */
function ownKey(e: KeyboardEvent<HTMLElement>): boolean {
  return (
    e.target === e.currentTarget &&
    !e.defaultPrevented &&
    !e.nativeEvent.isComposing
  );
}

/**
 * Move focus to a stop of the walk. A mounted stop is focused at once; one a
 * window of its group has not mounted is held as `wanted`, the window is
 * asked to reveal it, and its ref focuses it when it mounts — no effect, no
 * polling. A stop in the walk that nothing can mount is a renderer bug (a
 * sequence listing keys it never draws), thrown.
 */
export function focusStop(id: StopId): void {
  const stop = id.owner.stops.get(id.key);
  if (stop !== undefined) {
    id.owner.root.wanted = null;
    focusElement(stop.el, { reveal: true });
    return;
  }
  const window = windowOf(id.owner, id.key);
  if (window === null)
    throw new Error(
      `focus-group: the stop "${id.key}" is in the walk but not mounted, and no window of its group draws it — a sequence lists a key its renderer does not draw, or its window (useFocusReveal) sits outside the group`,
    );
  setWanted(id.owner.root, id);
  window.reveal(id.key);
}

/** The rects a grid entry's ↑/↓ chooses among, keyed by walk index. */
function gridRects(walk: readonly WalkEntry[], at: number): Map<number, Rect> {
  const entry = walk[at]!;
  const movement = entry.unit.movement;
  if (movement.kind !== "grid") throw new Error("gridRects on a list entry");
  const out = new Map<number, Rect>();
  const { rect } = movement;
  if (rect !== undefined) {
    // The layout's own numbers: every stop of the sequence, mounted or not.
    walk.forEach((e, i) => {
      if (e.unit !== entry.unit) return;
      const r = rect(e.key);
      if (r !== undefined) out.set(i, r);
    });
    return out;
  }
  // Measured: every mounted stop of the group's measured grids, in one
  // coordinate space (the client's) — across sections.
  walk.forEach((e, i) => {
    if (e.owner !== entry.owner) return;
    const m = e.unit.movement;
    if (m.kind !== "grid" || m.rect !== undefined) return;
    const el = e.owner.stops.get(e.key)?.el;
    if (el === undefined) return;
    const b = el.getBoundingClientRect();
    out.set(i, { x: b.left, y: b.top, w: b.width, h: b.height });
  });
  return out;
}

/**
 * Where a key moves from walk index `at`, by the entry's segment movement.
 * A grid's ↑/↓ goes to the nearest stop that way; with none, it leaves the
 * grid — to the walk's next stop after its last one (or the one before its
 * first). Its ←/→ go in walk order — a measured grid is laid out in it, row
 * after row — except over a layout's `rect`, whose page is not its order (a
 * masonry: the next tile in order may sit in any column), where they go to
 * the nearest stop that way too, and stop at the grid's side.
 */
export function stepWalk(
  walk: readonly WalkEntry[],
  at: number,
  key: string,
): Step {
  const movement = walk[at]!.unit.movement;
  if (movement.kind === "list")
    return stepInOrder(walk.length, at, key, movement.axis);
  const direction = arrowDirection(key);
  const across = direction === "left" || direction === "right";
  if (direction === null || (across && movement.rect === undefined))
    return stepInOrder(walk.length, at, key, "horizontal");
  const rects = gridRects(walk, at);
  const near = nearestInDirection(rects, at, direction);
  if (near !== null) return { kind: "to", index: near };
  if (across) return { kind: "edge", direction };
  const indexes = [...rects.keys(), at];
  const index =
    direction === "down" ? Math.max(...indexes) + 1 : Math.min(...indexes) - 1;
  if (index < 0 || index >= walk.length) return { kind: "edge", direction };
  return { kind: "to", index };
}

/** The field ↑ returns to from the walk's top: the nearest group's, inner
 *  first. */
function fieldAbove(group: GroupNode): HTMLElement | null {
  for (let g: GroupNode | null = group; g !== null; g = g.parent) {
    for (const field of g.fields) if (field.el !== null) return field.el;
  }
  return null;
}

/**
 * A stop's keydown, in order: the segment's `onKey` (a tree's ←/→, Shift+↑/↓,
 * ⌘A) → the walk (arrows by axis, Home / End) → Enter runs `open` (else
 * `activate`), Space runs `activate`. `preventDefault` only on a key acted
 * on; Escape is never acted on (the segment's `onKey` sees it, its answer
 * ignored), so a popover's Escape still closes it.
 */
export function onStopKeyDown(
  group: GroupNode,
  key: FocusKey,
  actions: StopActions,
  e: KeyboardEvent<HTMLElement>,
): void {
  if (!ownKey(e)) return;
  const walk = walkOf(group.root.top!);
  const at = indexIn(walk, { owner: group, key });
  const entry = walk[at];
  const handlers = entry?.unit.sequence?.handlers.current;
  // Escape is seen (a segment's selection clears) but never acted on here:
  // its answer is ignored and the event is never prevented, so a popover's
  // Escape still closes it.
  if (e.key === "Escape") {
    handlers?.onKey?.(e, key);
    return;
  }
  if (handlers?.onKey !== undefined) {
    const result = handlers.onKey(e, key);
    if (result.kind === "focus") {
      e.preventDefault();
      focusStop({ owner: group, key: result.key });
      return;
    }
    if (result.kind === "handled") {
      e.preventDefault();
      return;
    }
  }
  if (entry !== undefined && plain(e)) {
    const step = stepWalk(walk, at, e.key);
    if (step.kind === "to") {
      e.preventDefault();
      const target = walk[step.index]!;
      focusStop(target);
      target.unit.sequence?.handlers.current.onFocusMove?.(target.key);
      return;
    }
    if (step.kind === "edge") {
      e.preventDefault();
      if (step.direction === "up") {
        const field = fieldAbove(group);
        if (field !== null) focusElement(field, { reveal: true });
      }
      return;
    }
  }
  activateStop(actions, e);
}

/** Enter runs `open` (else `activate`), Space runs `activate` — the whole of
 *  a stop's keyboard outside any group, and the last step inside one. */
export function activateStop(
  actions: StopActions,
  e: KeyboardEvent<HTMLElement>,
): void {
  if (!ownKey(e)) return;
  if (e.key === "Enter") {
    if (actions.open !== undefined) {
      e.preventDefault();
      actions.open();
      return;
    }
  } else if (e.key !== " ") return;
  if (actions.activate === undefined) return;
  e.preventDefault();
  runActivation(actions.activate, gestureOf(e));
}

/** ↓ from a field enters its group's walk at its first stop. */
export function onFieldKeyDown(
  group: GroupNode,
  e: KeyboardEvent<HTMLElement>,
): void {
  if (e.key !== "ArrowDown" || e.defaultPrevented || !plain(e)) return;
  if (e.nativeEvent.isComposing) return;
  const first = unitsOf(group).units[0];
  if (first === undefined) return;
  e.preventDefault();
  focusStop({ owner: first.owner, key: first.keys[0]! });
}
