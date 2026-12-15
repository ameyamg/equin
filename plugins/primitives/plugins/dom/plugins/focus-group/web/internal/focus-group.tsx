import type {
  FocusKey,
  KeyResult,
  Movement,
  StopActivation,
} from "@plugins/primitives/plugins/dom/plugins/focus-group/core";
import type { Activation } from "@plugins/primitives/plugins/link-gesture/core";
import {
  activationProps,
  type LinkGestureProps,
} from "@plugins/primitives/plugins/link-gesture/web";
import { focusElement } from "@plugins/primitives/plugins/dom/plugins/scroll-reveal/web";
import {
  useFocusScope,
  type FocusScope,
} from "@plugins/primitives/plugins/dom/plugins/focus-group/plugins/boundary/web";
import {
  useLatestRef,
  useLatestSelector,
  useLatestStore,
  type LatestStore,
} from "@plugins/primitives/plugins/latest-ref/web";
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefCallback,
} from "react";
import {
  addReveal,
  addSequence,
  attachField,
  attachStop,
  createGroup,
  createRoot,
  createSequence,
  fallBackFrom,
  mountGroup,
  rememberStop,
  setGroupMovement,
  setGroupPreferred,
  setSequenceKeys,
  setSequenceMovement,
  type FallbackChain,
  type GroupNode,
  type RevealHandlers,
  type SequenceHandlers,
  type StopActions,
  type StopId,
} from "./group";
import { activateStop, onFieldKeyDown, onStopKeyDown } from "./keys";
import { openActivation } from "./stop-activation";

interface GroupContextValue {
  node: GroupNode;
  /** The focus scope the group was rendered in: a group (or stop) in
   *  another scope — inside a popover opened from it — does not join it. */
  scope: FocusScope;
  /** The root's tab stop — shared by every joined group. */
  tabStop: LatestStore<StopId | null>;
}

const GroupContext = createContext<GroupContextValue | null>(null);

const FallbackContext = createContext<{
  chain: FallbackChain;
  scope: FocusScope;
} | null>(null);

/**
 * The enclosing group, if it is in this component's focus scope. React
 * context crosses a portal: a popover's content (its own `FocusBoundary`,
 * ui-kit's `OverlayPanel`) sees the group of the card it was opened from,
 * and must not join its walk.
 */
function useEnclosingGroup(): GroupContextValue | null {
  const ctx = useContext(GroupContext);
  const scope = useFocusScope();
  return ctx !== null && ctx.scope === scope ? ctx : null;
}

/** The enclosing `FocusFallback`s, if they are in this scope. */
function useEnclosingFallback(): FallbackChain | null {
  const ctx = useContext(FallbackContext);
  const scope = useFocusScope();
  return ctx !== null && ctx.scope === scope ? ctx.chain : null;
}

export interface FocusGroupProps {
  /** How arrows move between this group's stops (a sequence may say its
   *  own). Default: a vertical list. */
  movement?: Movement;
  /** The stop Tab lands on while focus has not been in the group since it
   *  last changed — the selected row. Ignored while it is not in the walk. */
  preferred?: FocusKey;
  children: ReactNode;
}

/**
 * A set of focusable items moved between with the arrow keys, with ONE tab
 * stop (roving tabindex). It draws no element: its stops (`useFocusStop`) are
 * wherever its children put them, ordered by sequences (`useFocusSequence`)
 * and else by their place on the page.
 *
 * A `FocusGroup` inside another JOINS it as a segment: one walk, one tab stop
 * — a tree inside a picker (a "No tag" row, the tree, a "New tag" row), a
 * nested table inside a DataView.
 *
 * A focus move re-renders two stops (the old and new tab stop) and nothing
 * else: the tab stop is published through a store each stop reads one answer
 * of.
 */
export function FocusGroup({
  movement,
  preferred,
  children,
}: FocusGroupProps): ReactNode {
  const parent = useEnclosingGroup();
  const scope = useFocusScope();
  const [tabStop, setTabStop] = useState<StopId | null>(null);
  const [node] = useState(() =>
    createGroup(
      parent?.node ?? null,
      parent?.node.root ?? createRoot(setTabStop),
    ),
  );
  const store = useLatestStore(tabStop);
  const value = useMemo<GroupContextValue>(
    () => ({ node, scope, tabStop: parent?.tabStop ?? store }),
    [node, scope, parent, store],
  );

  useLayoutEffect(() => {
    setGroupMovement(node, movement);
  });
  useLayoutEffect(() => {
    setGroupPreferred(node, preferred);
  }, [node, preferred]);
  useLayoutEffect(() => mountGroup(node), [node]);

  return (
    <GroupContext.Provider value={value}>{children}</GroupContext.Provider>
  );
}

function useGroupOrThrow(hook: string): GroupContextValue {
  const ctx = useEnclosingGroup();
  if (ctx === null) throw new Error(`${hook} must be used inside a FocusGroup`);
  return ctx;
}

/** Focus a stop a key was waiting for, as the user's own navigation. */
function revealFocus(el: HTMLElement): void {
  focusElement(el, { reveal: true });
}

/**
 * Leaves the enclosing focus group: stops below are groups of one. For a
 * COPY of items that are stops elsewhere — a drag overlay drawing the row
 * being dragged while the row itself stays mounted — never for items the
 * keys should reach.
 */
export function OutsideFocusGroup({
  children,
}: {
  children: ReactNode;
}): ReactNode {
  return <GroupContext.Provider value={null}>{children}</GroupContext.Provider>;
}

/**
 * Where focus falls when a stop under it leaves while holding focus — the
 * section header of a run of rows: collapsing the section takes the focused
 * row away (it folds out, inert, then unmounts) and focus lands on the
 * header that folded it, not on the page.
 *
 * `focus` moves focus there (the header's `RowFocus`); if focus is still on
 * the page after it (the header is gone too), the next `FocusFallback` out
 * is tried, then the nearest stop of the walk. Without one, focus goes to
 * the stop after the lost one, else the one before it. Nothing is moved
 * when focus did not fall to the page (the user put it somewhere).
 *
 * `leaving`: the stops under it are going away now (the section collapsed).
 * Focus on one of them goes to `focus` in the same commit, before the rows
 * are hidden — the rescue otherwise waits for the browser to blur a hidden
 * row, which not every engine does.
 */
export function FocusFallback({
  focus,
  leaving = false,
  children,
}: {
  focus: () => void;
  leaving?: boolean;
  children: ReactNode;
}): ReactNode {
  const parent = useEnclosingFallback();
  const scope = useFocusScope();
  const latest = useLatestRef(focus);
  // Stable for the component's life: the stops under it read it as context,
  // and a new value per render would re-render every one of them.
  const chain = useMemo<FallbackChain>(
    () => ({ focus: () => latest.current(), parent, stops: new Set() }),
    [latest, parent],
  );
  useLayoutEffect(() => {
    if (leaving) fallBackFrom(chain);
  }, [leaving, chain]);
  const fallbackValue = useMemo(() => ({ chain, scope }), [chain, scope]);
  return (
    <FallbackContext.Provider value={fallbackValue}>
      {children}
    </FallbackContext.Provider>
  );
}

export interface FocusStopOptions {
  /** What Enter and Space do (a click's activation — sealed or not; the
   *  click's gestures come with it from `useActivationStop`). */
  activate?: Activation | StopActivation;
  /** What Enter does instead of `activate` (open the row's pane). */
  open?: () => void;
}

/** Spread on the item's own focusable element. */
export interface FocusStopProps {
  ref: RefCallback<HTMLElement>;
  tabIndex: 0 | -1;
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
  onFocus: (e: FocusEvent<HTMLElement>) => void;
  "data-focus-key": FocusKey;
}

/**
 * Make an element a stop of the enclosing `FocusGroup`: the props carry its
 * focusability AND its keys — one tab stop per group (`tabIndex` 0 on it
 * alone), the arrows, Home / End, Enter / Space. Keys pressed in a control
 * inside the element are left alone.
 *
 * Outside any group it is a group of one: a tab stop whose Enter / Space run
 * `activate` / `open`.
 */
export function useFocusStop(
  key: FocusKey,
  options: FocusStopOptions = {},
): FocusStopProps {
  const ctx = useEnclosingGroup();
  const fallback = useEnclosingFallback();
  const actions = useLatestRef<StopActions>({
    activate:
      options.activate === undefined
        ? undefined
        : openActivation(options.activate),
    open: options.open,
    fallback,
  });
  const node = ctx?.node ?? null;
  const isTabStop = useLatestSelector(
    ctx?.tabStop ?? NO_GROUP_STORE,
    (t) => node === null || (t !== null && t.owner === node && t.key === key),
  );

  const ref = useCallback<RefCallback<HTMLElement>>(
    (el) => {
      if (node === null || el === null) return;
      return attachStop(node, key, el, actions, revealFocus);
    },
    [node, key, actions],
  );
  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      if (node === null) activateStop(actions.current, e);
      else onStopKeyDown(node, key, actions.current, e);
    },
    [node, key, actions],
  );
  const onFocus = useCallback(
    (e: FocusEvent<HTMLElement>) => {
      if (node === null || e.target !== e.currentTarget) return;
      rememberStop({ owner: node, key });
    },
    [node, key],
  );
  return {
    ref,
    tabIndex: isTabStop ? 0 : -1,
    onKeyDown,
    onFocus,
    "data-focus-key": key,
  };
}

/**
 * An item that activates: the stop's props (`stop`) AND the click's link
 * gestures (`gestures`: plain click opens here, ⌘ / middle-click open the
 * link's URL in a browser tab), from the ONE activation. Both go on the same
 * element. The only way to draw a `StopActivation` as a click: a sealed
 * activation cannot be spread without its stop.
 */
export interface ActivationStop {
  stop: FocusStopProps;
  gestures: Partial<LinkGestureProps>;
}

export function useActivationStop(
  key: FocusKey,
  options: FocusStopOptions,
): ActivationStop {
  const stop = useFocusStop(key, options);
  const gestures =
    options.activate === undefined
      ? {}
      : activationProps(openActivation(options.activate));
  return { stop, gestures };
}

/** The store a stop outside any group reads (never published). */
const NO_GROUP_STORE: LatestStore<StopId | null> = {
  get: () => null,
  rendered: () => null,
  subscribe: () => () => {},
};

export interface FocusSequenceOptions extends SequenceHandlers {
  /**
   * Every stop of the segment in MODEL order — drawn or not. A windowed list
   * passes all its keys: a stop scrolled out of the window is still reached
   * by the arrows, and mounted by the window's reveal (`useFocusReveal`).
   */
  keys: readonly FocusKey[];
  /** How arrows move in this segment. Default: the group's. */
  movement?: Movement;
  /**
   * A key on one of the segment's stops, before the walk sees it: answer
   * `focus` to move, `handled` when acted on, `pass` to leave it to the walk
   * (a tree's ←/→ open and close, its Shift+↑/↓ extend a range). Escape is
   * shown too (a selection clears) but its answer is ignored: it is never
   * prevented, so an enclosing popover still closes.
   */
  onKey?: (e: KeyboardEvent<HTMLElement>, at: FocusKey) => KeyResult;
  /** The walk moved focus to `key` by a key press (a list whose selection
   *  follows focus selects it). Not called for an `onKey` move or a click. */
  onFocusMove?: (key: FocusKey) => void;
  /**
   * The stops of this segment a stop that left while holding focus is now
   * behind, nearest first — a tree row moved under a folded parent: its
   * ancestors. The first in the walk takes focus (before any
   * `FocusFallback`). Absent or empty: the fallbacks, then a neighbour.
   */
  lostTo?: (key: FocusKey) => readonly FocusKey[];
}

/**
 * Declare the model order of some of the group's stops — a segment of its
 * walk. Stops in no sequence are walked in page order.
 */
export function useFocusSequence({
  keys,
  movement,
  onKey,
  onFocusMove,
  lostTo,
}: FocusSequenceOptions): void {
  const { node } = useGroupOrThrow("useFocusSequence");
  const handlers = useLatestRef<SequenceHandlers>({
    onKey,
    onFocusMove,
    lostTo,
  });
  const [entry] = useState(() => createSequence(keys, movement, handlers));
  useLayoutEffect(() => {
    setSequenceMovement(entry, movement);
  });
  useLayoutEffect(() => {
    setSequenceKeys(node, entry, keys);
  }, [entry, keys, node]);
  useLayoutEffect(() => addSequence(node, entry), [node, entry]);
}

/**
 * A window (a virtualized list) tells its group how to mount a stop it is
 * not drawing: `has(key)` — the key is one of its rows; `reveal(key)` —
 * scroll it in; `element()` — where the window sits on the page. A stop a key
 * moves to is focused by its own ref once it mounts. No-op outside a group.
 *
 * The window's item keys must be its stops' focus keys.
 */
export function useFocusReveal(handlers: RevealHandlers): void {
  const ctx = useEnclosingGroup();
  const latest = useLatestRef(handlers);
  const node = ctx?.node ?? null;
  useLayoutEffect(
    () => (node === null ? undefined : addReveal(node, latest)),
    [node, latest],
  );
}

/**
 * The group's current tab stop key — the stop focus is on, or comes back to
 * on Tab — read without re-rendering (a window reads it when it computes its
 * range, to keep that row mounted while scrolled away). `null` outside a
 * group, or while the tab stop is in another (joined) group.
 */
export function useTabStopKey(): { get(): FocusKey | null } {
  const ctx = useEnclosingGroup();
  return useMemo(() => {
    if (ctx === null) return { get: () => null };
    const { node } = ctx;
    return {
      // The resolved tab stop, not the store's committed value: a window
      // asked to `keep` a new tab stop renders before the store commits.
      get() {
        const t = node.root.current;
        return t !== null && t.owner === node ? t.key : null;
      },
    };
  }, [ctx]);
}

/**
 * A text field above the group's stops (a search box): ↓ from it enters the
 * walk at its first stop, and ↑ from the walk's first stop returns to it.
 * A handler of the field's own that takes ↓ first (open suggestions) calls
 * `preventDefault` and keeps it.
 */
export function useFocusField(): {
  ref: RefCallback<HTMLElement>;
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
} {
  const { node } = useGroupOrThrow("useFocusField");
  const ref = useCallback<RefCallback<HTMLElement>>(
    (el) => (el === null ? undefined : attachField(node, el)),
    [node],
  );
  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLElement>) => onFieldKeyDown(node, e),
    [node],
  );
  return { ref, onKeyDown };
}
