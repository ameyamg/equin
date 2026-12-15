import type {
  FocusKey,
  KeyResult,
  Movement,
} from "@plugins/primitives/plugins/dom/plugins/focus-group/core";
import type { Activation } from "@plugins/primitives/plugins/link-gesture/core";
import type { KeyboardEvent } from "react";
import { generatesBox } from "@plugins/primitives/plugins/dom/plugins/box-presence/web";
import { focusElement } from "@plugins/primitives/plugins/dom/plugins/scroll-reveal/web";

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
  /** The `FocusFallback`s around the stop, innermost first (`null`: none). */
  fallback: FallbackChain | null;
}

/** A `FocusFallback` and the ones around it: where focus falls when a stop
 *  under it leaves while holding focus. */
export interface FallbackChain {
  readonly focus: () => void;
  readonly parent: FallbackChain | null;
  /** The mounted stops under it (nested fallbacks' included). */
  readonly stops: Set<HTMLElement>;
}

export interface StopEntry {
  readonly key: FocusKey;
  readonly el: HTMLElement;
  readonly actions: { readonly current: StopActions };
}

export interface SequenceHandlers {
  onKey?: (e: KeyboardEvent<HTMLElement>, at: FocusKey) => KeyResult;
  onFocusMove?: (key: FocusKey) => void;
  lostTo?: (key: FocusKey) => readonly FocusKey[];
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
  /** A stop that left while holding focus, waiting for its rescue. */
  lost: LostStop | null;
  /** Whether `wanted` has its drop listeners on the document. */
  watchingWanted: boolean;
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
    lost: null,
    watchingWanted: false,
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
export function outOfReach(el: Element): boolean {
  return el.closest("[inert]") !== null || !generatesBox(el) || invisible(el);
}

/** `visibility: hidden` (or `collapse`) — computed, so a child made visible
 *  again under a hidden parent counts as drawn. It has a box but no one sees
 *  it, and the browser will not keep focus on it. */
function invisible(el: Element): boolean {
  const view = el.ownerDocument.defaultView;
  return view !== null && view.getComputedStyle(el).visibility !== "visible";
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
  // One pair of listeners per root, however many stops were wanted since.
  if (root.watchingWanted) return;
  root.watchingWanted = true;
  const drop = () => {
    document.removeEventListener("focusin", drop, true);
    document.removeEventListener("pointerdown", drop, true);
    root.watchingWanted = false;
    root.wanted = null;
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

/** Mount a group: the root starts publishing (and watching for its focused
 *  stop going out of reach); a nested one joins its parent. */
export function mountGroup(node: GroupNode): () => void {
  const root = node.root;
  const parent = node.parent;
  if (parent === null) {
    root.mounted = true;
    publishTabStop(root);
    const onFocusOut = (e: FocusEvent) => watchFocusOut(root, e);
    document.addEventListener("focusout", onFocusOut, true);
    return () => {
      root.mounted = false;
      document.removeEventListener("focusout", onFocusOut, true);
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
  const fallback = actions.current.fallback;
  for (let f = fallback; f !== null; f = f.parent) f.stops.add(el);
  scheduleTabStop(root);
  const wanted = root.wanted;
  if (wanted !== null && wanted.owner === node && wanted.key === key) {
    // Re-attached with focus still on it (its ref changed): nothing to do.
    if (el.contains(document.activeElement)) root.wanted = null;
    else focus(el);
  }
  return () => {
    // Leaving with focus on it (or on a control inside it): React detaches
    // a ref before it removes the element, so focus is still there to see.
    if (el.contains(document.activeElement))
      loseStop({ owner: node, key }, el, actions.current.fallback);
    for (let f = fallback; f !== null; f = f.parent) f.stops.delete(el);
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

// ── Losing the focused stop ─────────────────────────────────────────────
//
// The stop holding focus can leave under the user: it unmounts (a section
// collapsing, a row moved under a folded parent, a row deleted), or stays
// mounted out of reach (hidden, inert, `visibility: hidden`). The browser
// then drops focus on the page, and the arrow keys answer nothing until the
// user clicks back in. The group puts focus somewhere sensible instead —
// only once it has really fallen to the page: focus the user took elsewhere
// is never taken back.

/** A stop that left while holding focus, and what stood around it then. */
export interface LostStop {
  readonly id: StopId;
  readonly fallback: FallbackChain | null;
  /** The walk's other stops when it left, nearest first: those after it,
   *  then those before it. */
  readonly neighbours: readonly StopId[];
}

/** Whether focus is on no element: it fell to the page. */
function fellToPage(): boolean {
  const active = document.activeElement;
  return active === null || active === document.body;
}

/**
 * A stop is losing focus by leaving. Its place is read now, while the walk
 * around it is still the one the user saw; the rescue runs once the change
 * that took it is in (a microtask: the rest of the commit — the same key
 * mounting elsewhere, a moved row — lands first).
 */
export function loseStop(
  id: StopId,
  el: Element,
  fallback: FallbackChain | null,
): void {
  const root = id.owner.root;
  // The whole group is leaving (its root unmounted first): nothing to keep.
  if (!root.mounted) return;
  if (root.lost?.id.owner === id.owner && root.lost.id.key === id.key) return;
  const lost: LostStop = {
    id,
    fallback,
    neighbours: neighboursOf(root, id, el),
  };
  root.lost = lost;
  // The same key mounting again (a row moved, re-keyed into another window)
  // is the stop itself: its ref takes focus back.
  setWanted(root, id);
  queueMicrotask(() => rescueLost(root, lost));
}

/** The focused stop went out of reach while mounted (hidden, inert): the
 *  browser blurs it with nowhere to go. */
function watchFocusOut(root: FocusRoot, e: FocusEvent): void {
  if (e.relatedTarget !== null) return;
  const id = root.remembered;
  if (id === null) return;
  const stop = id.owner.stops.get(id.key);
  if (stop === undefined || !(e.target instanceof Node)) return;
  if (!stop.el.contains(e.target) || !outOfReach(stop.el)) return;
  loseStop(id, stop.el, stop.actions.current.fallback);
}

/**
 * The walk's stops around `el`, nearest first: after it, then before it.
 * Sides are read from the page (the stop may be out of the walk already: a
 * hidden one is); a stop not mounted takes the side of the one before it.
 */
function neighboursOf(root: FocusRoot, id: StopId, el: Element): StopId[] {
  if (root.top === null) return [];
  const before: StopId[] = [];
  const after: StopId[] = [];
  let side = before;
  for (const entry of walkOf(root.top)) {
    if (entry.owner === id.owner && entry.key === id.key) {
      side = after;
      continue;
    }
    const other = entry.owner.stops.get(entry.key)?.el;
    if (other !== undefined && other !== el && el.isConnected)
      side = documentOrder(other, el) < 0 ? before : after;
    side.push({ owner: entry.owner, key: entry.key });
  }
  return [...after, ...before.reverse()];
}

/** Where a stop that left is now behind, as its sequence says (a tree row
 *  moved under a folded parent: its ancestors, nearest first). */
function lostTo(id: StopId): StopId[] {
  for (const seq of id.owner.sequences) {
    const answer = seq.handlers.current.lostTo;
    if (answer === undefined) continue;
    const keys = answer(id.key);
    if (keys.length > 0) return keys.map((key) => ({ owner: id.owner, key }));
  }
  return [];
}

/**
 * Put focus back somewhere sensible, if it fell to the page: the stop the
 * lost one is now behind (`useFocusSequence`'s `lostTo`), else the
 * `FocusFallback`s around it, innermost first (a section's header), else the
 * nearest stop still in the walk — after it, then before it.
 */
function rescueLost(root: FocusRoot, lost: LostStop): void {
  if (root.lost !== lost) return;
  root.lost = null;
  if (!root.mounted || root.top === null) return;
  if (!fellToPage()) {
    // Focus went somewhere: to the stop itself, mounted again, or by the
    // user's hand. A stop mounting later must not take it.
    if (sameStop(root.wanted, lost.id)) root.wanted = null;
    return;
  }
  const still = lost.id.owner.stops.get(lost.id.key);
  // Back in reach, same element: it was moved in the page (a keyed reorder
  // detaches it for a moment, which blurs it) or shown again. It takes
  // focus back. (A blur by the user never gets here: it leaves the stop in
  // reach, and `watchFocusOut` only takes a stop out of reach.)
  if (still !== undefined && !outOfReach(still.el))
    return focusLostTo(root, lost.id);
  const walk = walkOf(root.top);
  const inWalk = new Map<GroupNode, Set<FocusKey>>();
  for (const e of walk) {
    let keys = inWalk.get(e.owner);
    if (keys === undefined) inWalk.set(e.owner, (keys = new Set()));
    keys.add(e.key);
  }
  const inWalkNow = (id: StopId) => inWalk.get(id.owner)?.has(id.key) === true;
  const behind = lostTo(lost.id).find(inWalkNow);
  if (behind !== undefined) return focusLostTo(root, behind);
  for (let f = lost.fallback; f !== null; f = f.parent) {
    f.focus();
    if (!fellToPage()) {
      root.wanted = null;
      return;
    }
  }
  const neighbour = lost.neighbours.find(inWalkNow);
  if (neighbour !== undefined) focusLostTo(root, neighbour);
}

function focusLostTo(root: FocusRoot, id: StopId): void {
  root.wanted = null;
  focusStop(id);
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

/**
 * A `FocusFallback` says its stops are leaving (`leaving`: its section is
 * collapsing): if focus is on one of them, it goes to the fallback now, in
 * the same commit — not when the browser blurs the hidden row, which not
 * every engine does for `display: none` or `inert`.
 */
export function fallBackFrom(chain: FallbackChain): void {
  const active = document.activeElement;
  if (active === null) return;
  for (const el of chain.stops) {
    if (el.contains(active)) {
      chain.focus();
      return;
    }
  }
}
