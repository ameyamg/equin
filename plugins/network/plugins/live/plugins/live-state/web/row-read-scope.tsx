import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";

// A list row's reads follow the row onto and off the screen
// (task-1795743274-oyeezx, decision D27). A row of a list is drawn whether or
// not it is on screen (a list that is not windowed mounts every row; a
// windowed one keeps its overscan), and every live read inside it — a chip's
// count, an avatar's row, a `renderRow`'s own `useLive` — used to be a
// subscription held for every MOUNTED row: 438 of the /agents tab's 574
// subscriptions were six per-row reads × 73 sidebar rows, 22% of them on
// screen (2026-11-27). Each is replayed on every restart.
//
// The list says which of its rows are on screen ({@link RowReadGate}) and
// draws each row under a {@link RowReadScope}. Every read under a row that is
// off screen is HELD: the substrate (`useResource` / `useResources`)
// subscribes nothing, sends no HTTP read, counts no pending mount, and hands
// back what it last had — the last answer the row drew, or `loading` for a
// read that never had one. Back on screen, it subscribes again (the server
// answers what changed meanwhile). Nobody sees a held read: its row is not on
// screen. So a list's subscriptions are bounded by the rows it SHOWS, never
// by how many it mounts — whatever the read, wherever in the row it is.
//
// A read under no row scope (a pane, a toolbar, the list's own reads) is
// never held.

/** Which rows of a list are on screen, as the list measures them. */
export interface RowReadGate {
  /** Whether the row keyed `rowKey` is on screen now. */
  onScreen(rowKey: string): boolean;
  /** Calls `onChange` whenever the row's `onScreen` answer may have moved. */
  subscribe(rowKey: string, onChange: () => void): () => void;
  /**
   * A live read is drawn in one of the list's rows: the list must measure
   * which rows are on screen (until one is, it need not — a list whose rows
   * read nothing watches nothing).
   */
  noteReader(): void;
}

/** The enclosing row's scope: whether its reads are held. `null`: no row. */
export interface RowReadScopeState {
  /** The row (or a row enclosing it) is off screen: its reads are held. */
  held: boolean;
  /** The gate of the row's list. */
  gate: RowReadGate;
  /** The key of the (innermost) row. */
  rowKey: string;
}

const RowReadScopeContext = createContext<RowReadScopeState | null>(null);

/**
 * The scope of the row this subtree is drawn in — `null` outside every list
 * row. Nested rows (a list inside a row) AND together: a row on screen inside
 * a row off screen is held.
 */
export function useRowReadScope(): RowReadScopeState | null {
  return useContext(RowReadScopeContext);
}

/**
 * Whether the reads of this subtree are held (it is in a row off screen) —
 * for a read: under a row, it tells the row's list it reads (`noteReader`).
 */
export function useReadsHeld(): boolean {
  const scope = useContext(RowReadScopeContext);
  const gate = scope?.gate ?? null;
  useEffect(() => {
    gate?.noteReader();
  }, [gate]);
  return scope?.held ?? false;
}

/**
 * Draws `children` as the row keyed `rowKey` of the list `gate` measures:
 * every live read under it is held while the row is off screen.
 */
export function RowReadScope({
  gate,
  rowKey,
  children,
}: {
  gate: RowReadGate;
  rowKey: string;
  children: ReactNode;
}): ReactNode {
  const parent = useContext(RowReadScopeContext);
  const subscribe = useCallback(
    (onChange: () => void) => gate.subscribe(rowKey, onChange),
    [gate, rowKey],
  );
  const onScreen = useSyncExternalStore(
    subscribe,
    () => gate.onScreen(rowKey),
    () => gate.onScreen(rowKey),
  );
  const held = (parent?.held ?? false) || !onScreen;
  const value = useMemo(() => ({ held, gate, rowKey }), [held, gate, rowKey]);
  return (
    <RowReadScopeContext.Provider value={value}>
      {children}
    </RowReadScopeContext.Provider>
  );
}

/**
 * A {@link RowReadGate} over a set of row keys a list publishes as it
 * measures them: `set(keys)` notifies exactly the rows whose answer moved.
 * `null` — not measured yet — holds every row: a read waits for the first
 * measurement rather than subscribing for rows the list will report off
 * screen a moment later.
 */
export function createRowReadGate(): RowReadGate & {
  set(keys: ReadonlySet<string> | null): void;
  /** Whether a live read was ever drawn in one of the list's rows. */
  isRead(): boolean;
  /** Calls `onRead` once, at the first `noteReader`. */
  subscribeRead(onRead: () => void): () => void;
} {
  let current: ReadonlySet<string> | null = null;
  let read = false;
  const readListeners = new Set<() => void>();
  const listeners = new Map<string, Set<() => void>>();
  return {
    onScreen: (key) => current !== null && current.has(key),
    noteReader() {
      if (read) return;
      read = true;
      for (const l of [...readListeners]) l();
    },
    isRead: () => read,
    subscribeRead(onRead) {
      readListeners.add(onRead);
      return () => readListeners.delete(onRead);
    },
    subscribe(key, onChange) {
      let set = listeners.get(key);
      if (set === undefined) {
        set = new Set();
        listeners.set(key, set);
      }
      set.add(onChange);
      return () => {
        set.delete(onChange);
        if (set.size === 0) listeners.delete(key);
      };
    },
    set(keys) {
      const prev = current;
      if (prev === keys) return;
      current = keys;
      for (const [key, set] of listeners) {
        const was = prev !== null && prev.has(key);
        const is = keys !== null && keys.has(key);
        if (was === is) continue;
        for (const l of [...set]) l();
      }
    },
  };
}
