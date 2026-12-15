import type {
  FocusKey,
  KeyResult,
  Movement,
} from "@plugins/primitives/plugins/dom/plugins/focus-group/core";
import type { Activation } from "@plugins/primitives/plugins/link-gesture/core";
import type { KeyboardEvent } from "react";
import { generatesBox } from "@plugins/primitives/plugins/dom/plugins/box-presence/web";

/**
 * The mutable model behind a `FocusGroup` tree: which stops are mounted,
 * which sequences give the model order, which windows can mount a stop, and
 * the one tab stop of the joined walk. Never React state: a focus move must
 * not re-render the list, so nothing here is rendered — the tab stop alone is
 * published (`FocusRoot.publish`) and read per stop through a selector.
 */

/** The latest actions of a mounted stop (read when a key lands). */
export interface StopActions {
  activate?: Activation;
  open?: () => void;
}

export interface StopEntry {
  readonly key: FocusKey;
  readonly el: HTMLElement;
  readonly actions: { readonly current: StopActions };
}

export interface SequenceHandlers {
  onKey?: (e: KeyboardEvent<HTMLElement>, at: FocusKey) => KeyResult;
  onFocusMove?: (key: FocusKey) => void;
}

export interface SequenceEntry {
  keys: readonly FocusKey[];
  keySet: ReadonlySet<FocusKey>;
  movement: Movement | undefined;
  readonly handlers: { readonly current: SequenceHandlers };
}

export interface RevealHandlers {
  has(key: FocusKey): boolean;
  reveal(key: FocusKey): void;
  /** The group's tab stop moved to `key`, a row this window does not draw
   *  (a new `preferred`, a remembered row deleted): draw it, so Tab has
   *  somewhere to land. */
  keep(key: FocusKey): void;
  /** An element standing where the window's stops are (its sizer), placing
   *  a sequence none of whose stops is mounted. */
  element(): Element | null;
}

export interface RevealEntry {
  readonly handlers: { readonly current: RevealHandlers };
}

export interface FieldEntry {
  el: HTMLElement | null;
}

/** A stop, named: its key in the group that owns it. Keys are per group, so
 *  two joined groups may reuse one (a tree id and a search row's id). */
export interface StopId {
  readonly owner: GroupNode;
  readonly key: FocusKey;
}

export interface GroupNode {
  readonly parent: GroupNode | null;
  readonly root: FocusRoot;
  readonly stops: Map<FocusKey, StopEntry>;
  readonly sequences: Set<SequenceEntry>;
  readonly children: Set<GroupNode>;
  readonly reveals: Set<RevealEntry>;
  readonly fields: Set<FieldEntry>;
  movement: Movement;
  preferred: FocusKey | undefined;
  /** Whether `preferred` was set once (its first value is no change). */
  preferredSet: boolean;
}

export interface FocusRoot {
  top: GroupNode | null;
  /** The stop focus was on last (kept after focus leaves: Tab comes back). */
  remembered: StopId | null;
  /** A stop a key moved to before it was mounted: focused by its ref. */
  wanted: StopId | null;
  /** The tab stop last published. */
  current: StopId | null;
  readonly publish: (tabStop: StopId | null) => void;
  pending: boolean;
  mounted: boolean;
}

export const DEFAULT_MOVEMENT: Movement = { kind: "list", axis: "vertical" };

export function createRoot(
  publish: (tabStop: StopId | null) => void,
): FocusRoot {
  return {
    top: null,
    remembered: null,
    wanted: null,
    current: null,
    publish,
    pending: false,
    mounted: false,
  };
}

export function createGroup(
  parent: GroupNode | null,
  root: FocusRoot,
): GroupNode {
  const node: GroupNode = {
    parent,
    root,
    stops: new Map(),
    sequences: new Set(),
    children: new Set(),
    reveals: new Set(),
    fields: new Set(),
    movement: DEFAULT_MOVEMENT,
    preferred: undefined,
    preferredSet: false,
  };
  if (parent === null) root.top = node;
  return node;
}

// ── The walk ────────────────────────────────────────────────────────────

/** A run of stops moved through by one rule: a sequence, or one loose stop. */
export interface Unit {
  readonly owner: GroupNode;
  readonly keys: readonly FocusKey[];
  readonly movement: Movement;
  readonly sequence: SequenceEntry | null;
}

export interface WalkEntry {
  readonly owner: GroupNode;
  readonly key: FocusKey;
  readonly unit: Unit;
}

function documentOrder(a: Element, b: Element): number {
  if (a === b) return 0;
  return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING
    ? -1
    : 1;
}

/** The window of `group` that draws `key`, if any. A window serves the
 *  group it sits in: keys are per group, so an ancestor's window answering
 *  for the same key would be another item. */
export function windowOf(
  group: GroupNode,
  key: FocusKey,
): RevealHandlers | null {
  for (const reveal of group.reveals)
    if (reveal.handlers.current.has(key)) return reveal.handlers.current;
  return null;
}

/**
 * Whether an element is out of the user's reach: under `display: none` (a
 * collapsed section whose rows stay mounted while warm) or `inert` (content
 * folding away). Such a stop is in no walk — focusing it would land nowhere.
 */
function outOfReach(el: Element): boolean {
  return el.closest("[inert]") !== null || !generatesBox(el);
}

/** Where a sequence sits on the page: any mounted stop of it in reach
 *  (sequences never interleave, so any one orders it — read over the few
 *  mounted stops, never the keys), else the element of the window drawing
 *  its first key. `null` — out of the walk — when that is out of reach too
 *  (a collapsed section's rows). */
function placeOfSequence(group: GroupNode, seq: SequenceEntry): Element | null {
  for (const [key, stop] of group.stops)
    if (seq.keySet.has(key) && !outOfReach(stop.el)) return stop.el;
  const first = seq.keys[0];
  if (first === undefined) return null;
  const el = windowOf(group, first)?.element() ?? null;
  return el === null || outOfReach(el) ? null : el;
}

/** Whether a stop is in one of its group's sequences. */
function inSequence(group: GroupNode, key: FocusKey): boolean {
  for (const seq of group.sequences) if (seq.keySet.has(key)) return true;
  return false;
}

/**
 * A group's units in page order. Each sequence, each nested group and each
 * loose stop (mounted, in no sequence) is placed by an element and the places
 * are sorted in document order — the renderers have no container in common,
 * so order is read from the page. A unit with no place (a sequence none of
 * whose stops is mounted and no window can mount) is not in the walk, nor is
 * one out of reach (hidden or inert: a collapsed section, a row folding out).
 */
export function unitsOf(group: GroupNode): {
  units: Unit[];
  place: Element | null;
} {
  const placed: { place: Element; units: Unit[] }[] = [];
  for (const seq of group.sequences) {
    if (seq.keys.length === 0) continue;
    const place = placeOfSequence(group, seq);
    if (place === null) continue;
    placed.push({
      place,
      units: [
        {
          owner: group,
          keys: seq.keys,
          movement: seq.movement ?? group.movement,
          sequence: seq,
        },
      ],
    });
  }
  for (const [key, stop] of group.stops) {
    if (inSequence(group, key) || outOfReach(stop.el)) continue;
    placed.push({
      place: stop.el,
      units: [
        { owner: group, keys: [key], movement: group.movement, sequence: null },
      ],
    });
  }
  for (const child of group.children) {
    const inner = unitsOf(child);
    if (inner.place !== null)
      placed.push({ place: inner.place, units: inner.units });
  }
  placed.sort((a, b) => documentOrder(a.place, b.place));
  return {
    units: placed.flatMap((p) => p.units),
    place: placed[0]?.place ?? null,
  };
}

export function walkOf(group: GroupNode): WalkEntry[] {
  const out: WalkEntry[] = [];
  for (const unit of unitsOf(group).units)
    for (const key of unit.keys) out.push({ owner: unit.owner, key, unit });
  return out;
}

export function indexIn(walk: readonly WalkEntry[], id: StopId): number {
  return walk.findIndex((e) => e.owner === id.owner && e.key === id.key);
}

// ── The tab stop ────────────────────────────────────────────────────────

function attached(group: GroupNode): boolean {
  for (let g = group; g.parent !== null; g = g.parent) {
    if (!g.parent.children.has(g)) return false;
  }
  return group.root.top !== null;
}

/** Whether the group holds `key` as a stop the user can reach: mounted and
 *  in reach, or in one of its sequences and not mounted yet. */
function holds(group: GroupNode, key: FocusKey): boolean {
  const stop = group.stops.get(key);
  if (stop !== undefined) return !outOfReach(stop.el);
  return inSequence(group, key);
}

function inWalk(id: StopId): boolean {
  return attached(id.owner) && holds(id.owner, id.key);
}

/** The first group, outermost first, whose `preferred` stop it holds. */
function preferredStop(group: GroupNode): StopId | null {
  if (group.preferred !== undefined && holds(group, group.preferred))
    return { owner: group, key: group.preferred };
  for (const child of group.children) {
    const found = preferredStop(child);
    if (found !== null) return found;
  }
  return null;
}

function sameStop(a: StopId | null, b: StopId | null): boolean {
  return (
    a === b ||
    (a !== null && b !== null && a.owner === b.owner && a.key === b.key)
  );
}

/**
 * The group's one tab stop: the stop focus was on last, while it is still in
 * the walk; else the preferred stop (a selected row); else the walk's first.
 */
export function resolveTabStop(root: FocusRoot): StopId | null {
  const top = root.top;
  if (top === null) return null;
  if (root.remembered !== null && inWalk(root.remembered))
    return root.remembered;
  const preferred = preferredStop(top);
  if (preferred !== null) return preferred;
  const first = unitsOf(top).units[0];
  if (first === undefined) return null;
  return { owner: first.owner, key: first.keys[0]! };
}

export function publishTabStop(root: FocusRoot): void {
  if (!root.mounted) return;
  const next = resolveTabStop(root);
  if (sameStop(next, root.current)) return;
  root.current = next;
  root.publish(next);
  // Not drawn (a window scrolled elsewhere): the window draws it, or no
  // element of the group would be tabbable.
  if (next !== null && !next.owner.stops.has(next.key))
    windowOf(next.owner, next.key)?.keep(next.key);
}

/** Whether the stop `id` holds DOM focus right now. */
function holdsFocus(id: StopId): boolean {
  const el = id.owner.stops.get(id.key)?.el;
  return el !== undefined && el === document.activeElement;
}

/**
 * A key moved to a stop that is not mounted: hold it until its ref mounts.
 * Focus or a press landing anywhere first drops it — a row mounting long
 * after (the user scrolled there) must not take focus from where they went.
 */
export function setWanted(root: FocusRoot, id: StopId): void {
  root.wanted = id;
  const drop = () => {
    document.removeEventListener("focusin", drop, true);
    document.removeEventListener("pointerdown", drop, true);
    if (root.wanted === id) root.wanted = null;
  };
  document.addEventListener("focusin", drop, true);
  document.addEventListener("pointerdown", drop, true);
}

/** A stop took focus (a click, Tab, a key): it is the tab stop now. */
export function rememberStop(id: StopId): void {
  const root = id.owner.root;
  root.wanted = null;
  root.remembered = id;
  publishTabStop(root);
}

/**
 * Re-resolve the tab stop once the current batch of changes is in: stops
 * mount and unmount one ref at a time (a window scrolling), and the walk is
 * read once for all of them. Only the tab index depends on it — nothing is
 * drawn differently — so it may land a frame later.
 */
export function scheduleTabStop(root: FocusRoot): void {
  if (root.pending) return;
  root.pending = true;
  queueMicrotask(() => {
    root.pending = false;
    publishTabStop(root);
  });
}

// ── Registration ────────────────────────────────────────────────────────
// Every write to the model goes through these: the hooks hold the model in
// React state (one identity for the component's life), which a hook may not
// write itself (react-hooks/immutability).

export function setGroupMovement(
  node: GroupNode,
  movement: Movement | undefined,
): void {
  node.movement = movement ?? DEFAULT_MOVEMENT;
}

/**
 * A new preferred stop (the selection moved) is where Tab comes back to — a
 * CHANGE of it: a group mounting with one (a nested tree joining) displaces
 * nothing, and neither does any change while focus is on the remembered stop
 * (it stays the tab stop, and so stays drawn).
 */
export function setGroupPreferred(
  node: GroupNode,
  preferred: FocusKey | undefined,
): void {
  const changed = node.preferredSet && node.preferred !== preferred;
  node.preferred = preferred;
  node.preferredSet = true;
  const root = node.root;
  if (changed && root.remembered !== null && !holdsFocus(root.remembered))
    root.remembered = null;
  scheduleTabStop(root);
}

/** Mount a group: the root starts publishing; a nested one joins its parent. */
export function mountGroup(node: GroupNode): () => void {
  const root = node.root;
  const parent = node.parent;
  if (parent === null) {
    root.mounted = true;
    publishTabStop(root);
    return () => {
      root.mounted = false;
    };
  }
  parent.children.add(node);
  scheduleTabStop(root);
  return () => {
    parent.children.delete(node);
    scheduleTabStop(root);
  };
}

/**
 * A stop's element mounted: register it, and focus it if a key was waiting
 * for it (`wanted`). Answers the cleanup for when it unmounts.
 */
export function attachStop(
  node: GroupNode,
  key: FocusKey,
  el: HTMLElement,
  actions: { readonly current: StopActions },
  focus: (el: HTMLElement) => void,
): () => void {
  const root = node.root;
  const held = node.stops.get(key);
  // No flaw: one item drawn twice under one group (a drag overlay's copy) is
  // a renderer error the API cannot see coming; OutsideFocusGroup is the
  // spelling for a copy that is not a stop.
  if (held !== undefined && held.el !== el)
    throw new Error(
      `focus-group: two mounted stops share the key "${key}" in one group`,
    );
  const entry: StopEntry = { key, el, actions };
  node.stops.set(key, entry);
  scheduleTabStop(root);
  const wanted = root.wanted;
  if (wanted !== null && wanted.owner === node && wanted.key === key) focus(el);
  return () => {
    if (node.stops.get(key) === entry) node.stops.delete(key);
    scheduleTabStop(root);
  };
}

export function createSequence(
  keys: readonly FocusKey[],
  movement: Movement | undefined,
  handlers: { readonly current: SequenceHandlers },
): SequenceEntry {
  return { keys, keySet: new Set(keys), movement, handlers };
}

export function setSequenceMovement(
  entry: SequenceEntry,
  movement: Movement | undefined,
): void {
  entry.movement = movement;
}

export function setSequenceKeys(
  node: GroupNode,
  entry: SequenceEntry,
  keys: readonly FocusKey[],
): void {
  if (entry.keys === keys) return;
  entry.keys = keys;
  entry.keySet = new Set(keys);
  scheduleTabStop(node.root);
}

export function addSequence(node: GroupNode, entry: SequenceEntry): () => void {
  node.sequences.add(entry);
  scheduleTabStop(node.root);
  return () => {
    node.sequences.delete(entry);
    scheduleTabStop(node.root);
  };
}

export function addReveal(
  node: GroupNode,
  handlers: { readonly current: RevealHandlers },
): () => void {
  const entry: RevealEntry = { handlers };
  node.reveals.add(entry);
  return () => {
    node.reveals.delete(entry);
  };
}

export function attachField(node: GroupNode, el: HTMLElement): () => void {
  const entry: FieldEntry = { el };
  node.fields.add(entry);
  return () => {
    node.fields.delete(entry);
  };
}
