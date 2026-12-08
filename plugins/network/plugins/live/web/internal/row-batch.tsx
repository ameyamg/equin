import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  createRowReadGate,
  RowReadScope,
  useRowReadScope,
  type ResourceResult,
  type RowReadGate,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import { useLive } from "./use-live";
import {
  idKeyOf,
  type LiveRowsCollection,
} from "@plugins/network/plugins/live/core";
import {
  lagMs,
  RowReadLag,
  RowReadLagContext,
  rowReadLagOn,
  type TupleTiming,
} from "./row-read-lag";

// A list's rows read by id, one read per collection (task-1795743274-oyeezx,
// decision D27). Every `useLive(c, { id })` drawn inside a list row
// (`LiveRowScope`) is a member of its list's batch: the list holds ONE
// `useLive(c, { ids })` per collection over the ids its ON-SCREEN rows ask
// for (`LiveRowsHost`), and each row reads its row out of it. A row off
// screen asks for nothing (its reads are held: live-state's
// `RowReadScope`), so a list of 73 rows with 20 on screen and 3 chips each
// reading a row of their own collection holds 3 subscriptions, not 219.
//
// The set follows the screen: a row coming on screen adds its id, one leaving
// drops it — a new `{ ids }` tuple, its old one released at once. A row whose
// id was already answered keeps that answer while the new tuple loads, so a
// row on screen never flashes back to loading when another row scrolls in.
// An id nobody reads any more keeps its last answer in a bounded LRU
// (`RELEASED_ANSWERS_MAX`): a row scrolled back to — remounted, or back on
// screen — draws it at once, and the tuple it rejoins refreshes it. A known
// earlier answer, live again within one round trip; an id never answered
// still starts as loading.

/**
 * How many released ids' last answers a list's batch keeps, across its
 * collections: the rows a reader is likely to scroll back to. A count, never
 * a time: a list left alone holds what it held.
 */
export const RELEASED_ANSWERS_MAX = 1000;

/** One row's answer, as the `:rows` read of its one id would be: `[row]` or `[]`. */
type RowAnswer = ResourceResult<readonly unknown[]>;

// biome-ignore lint/suspicious/noExplicitAny: a batch holds collections of every row type; each member reads its own back by its collection.
type AnyRowsCollection = LiveRowsCollection<any>;

/** What a batch reads for one collection: the ids wanted, in a stable order. */
export interface BatchWanted {
  collection: AnyRowsCollection;
  ids: readonly string[];
}

/**
 * The rows the members of one list read by id, per collection: who wants
 * which id (refcounted), and the answer each id last had.
 */
export class RowBatch {
  private readonly wanted = new Map<
    string,
    { collection: AnyRowsCollection; ids: Map<string, number> }
  >();
  private readonly answers = new Map<string, RowAnswer>();
  /**
   * The last answer of each id nobody wants now, least recently released
   * first (a Map keeps insertion order), at most `releasedMax`.
   */
  private readonly released = new Map<string, RowAnswer>();
  private readonly listeners = new Map<string, Set<() => void>>();
  private readonly wantedListeners = new Set<() => void>();
  private snapshot: readonly BatchWanted[] = [];
  /**
   * The `row-reads` measurement (`./row-read-lag`), `null` when off: for
   * each wanted id, when it was first wanted and by which rows.
   */
  private readonly wants = new Map<
    string,
    { at: number; rowKeys: Map<string, number> }
  >();

  constructor(
    readonly lag: RowReadLag | null = null,
    private readonly releasedMax: number = RELEASED_ANSWERS_MAX,
  ) {}

  /**
   * A member wants `id` of `collection` read; the returned call releases it.
   * `rowKey` is the row it is drawn in (for the `row-reads` measurement).
   */
  want(collection: AnyRowsCollection, id: string, rowKey?: string): () => void {
    const ck = collection.key;
    const untrack =
      this.lag === null || rowKey === undefined
        ? null
        : this.trackWant(memberKey(ck, id), rowKey);
    let entry = this.wanted.get(ck);
    if (entry === undefined) {
      entry = { collection, ids: new Map() };
      this.wanted.set(ck, entry);
    }
    const ids = entry.ids;
    const n = ids.get(id) ?? 0;
    ids.set(id, n + 1);
    if (n === 0) {
      // Wanted again: its last answer is the batch's answer until the
      // tuple it joins answers (kept over that tuple's loading).
      const k = memberKey(ck, id);
      const kept = this.released.get(k);
      if (kept !== undefined) {
        this.released.delete(k);
        this.answers.set(k, kept);
        this.noteRevived(ck, id, rowKey);
      }
      this.wantedMoved();
    }
    return () => {
      untrack?.();
      const left = (ids.get(id) ?? 1) - 1;
      if (left > 0) {
        ids.set(id, left);
        return;
      }
      ids.delete(id);
      if (ids.size === 0 && this.wanted.get(ck)?.ids === ids) {
        this.wanted.delete(ck);
      }
      // Nobody reads it any more: its answer is kept as released (a known
      // answer only — a loading one says nothing).
      const k = memberKey(ck, id);
      const last = this.answers.get(k);
      this.answers.delete(k);
      if (last !== undefined && last.status !== "loading")
        this.keepReleased(k, last);
      this.wantedMoved();
    };
  }

  private keepReleased(k: string, answer: RowAnswer): void {
    this.released.delete(k);
    this.released.set(k, answer);
    while (this.released.size > this.releasedMax) {
      const oldest = this.released.keys().next().value;
      if (oldest === undefined) break;
      this.released.delete(oldest);
    }
  }

  /** The `row-reads` measurement: a row drew a kept answer as it was wanted. */
  private noteRevived(ck: string, id: string, rowKey?: string): void {
    const lag = this.lag;
    if (lag === null || rowKey === undefined) return;
    const a = lag.answered(ck, rowKey, performance.now());
    if (a === null) return;
    lag.log({
      k: "tuple",
      src: ck,
      status: "kept",
      n: 0,
      reloaded: null,
      ms: null,
      rows: [[rowKey, id, a[0], 0, a[1]]],
    });
  }

  private trackWant(k: string, rowKey: string): () => void {
    let w = this.wants.get(k);
    if (w === undefined) {
      w = { at: performance.now(), rowKeys: new Map() };
      this.wants.set(k, w);
    }
    const entry = w;
    entry.rowKeys.set(rowKey, (entry.rowKeys.get(rowKey) ?? 0) + 1);
    return () => {
      const n = (entry.rowKeys.get(rowKey) ?? 1) - 1;
      if (n > 0) entry.rowKeys.set(rowKey, n);
      else entry.rowKeys.delete(rowKey);
      if (entry.rowKeys.size === 0 && this.wants.get(k) === entry) {
        this.wants.delete(k);
      }
    };
  }

  /**
   * How many of `ids` (of the collection keyed `ck`) hold an answer now —
   * what a new tuple over them loads again (the `row-reads` measurement).
   */
  answeredCount(ck: string, ids: readonly string[]): number {
    let n = 0;
    for (const id of ids) {
      const a = this.answers.get(memberKey(ck, id));
      if (a !== undefined && a.status !== "loading") n += 1;
    }
    return n;
  }

  /** The answer `id` of the collection keyed `ck` last had; `undefined`: none yet. */
  read(ck: string, id: string): RowAnswer | undefined {
    const k = memberKey(ck, id);
    return this.answers.get(k) ?? this.released.get(k);
  }

  subscribe(ck: string, id: string, onChange: () => void): () => void {
    const k = memberKey(ck, id);
    let set = this.listeners.get(k);
    if (set === undefined) {
      set = new Set();
      this.listeners.set(k, set);
    }
    set.add(onChange);
    return () => {
      set.delete(onChange);
      if (set.size === 0) this.listeners.delete(k);
    };
  }

  /** What to read, per collection — a new array only when the sets moved. */
  readonly wantedNow = (): readonly BatchWanted[] => this.snapshot;

  readonly subscribeWanted = (onChange: () => void): (() => void) => {
    this.wantedListeners.add(onChange);
    return () => this.wantedListeners.delete(onChange);
  };

  /**
   * The read of `ids` of the collection keyed `ck` answered `result`: each
   * id's answer is its row (`[]`: not in the collection). While the read
   * loads, an id answered before keeps its answer.
   */
  publish(
    collection: AnyRowsCollection,
    ids: readonly string[],
    result: ResourceResult<readonly unknown[]>,
    /** The tuple's timing (the `row-reads` measurement; `null` when off). */
    tuple: TupleTiming | null = null,
  ): void {
    const ck = collection.key;
    const lag = this.lag;
    const now = lag === null ? 0 : performance.now();
    // [row key, id, published → answer, wanted → answer, on screen →
    // answer (null: answered before it came on screen)] per row answered
    // for the first time in its visit.
    const firsts: [string, string, number, number, number | null][] = [];
    const keyOf = idKeyOf(collection.id);
    const rowsOf = (rows: readonly unknown[]): Map<string, unknown> =>
      new Map(rows.map((r) => [keyOf(r), r]));
    // The rows the read holds, by id: its answer, or what it held before a
    // failure (none while it loads).
    let byId: Map<string, unknown> | null;
    switch (result.status) {
      case "ready":
        byId = rowsOf(result.data);
        break;
      case "error":
        byId = result.stale === undefined ? null : rowsOf(result.stale);
        break;
      case "loading":
        byId = null;
        break;
    }
    const { refetch } = result;
    for (const id of ids) {
      // A member released meanwhile wants no answer.
      if (this.wanted.get(ck)?.ids.has(id) !== true) continue;
      const k = memberKey(ck, id);
      const prev = this.answers.get(k);
      let next: RowAnswer;
      switch (result.status) {
        case "ready": {
          const row = byId?.get(id);
          next =
            prev?.status === "ready" &&
            prev.data.length === (row === undefined ? 0 : 1) &&
            prev.data[0] === row
              ? prev
              : {
                  status: "ready",
                  data: row === undefined ? [] : [row],
                  refetch,
                };
          break;
        }
        case "loading":
          // Answered before (the set moved, a new tuple loads): kept.
          if (prev !== undefined && prev.status !== "loading") continue;
          next = prev ?? { status: "loading", refetch };
          break;
        case "error": {
          const row = byId?.get(id);
          const held =
            row !== undefined
              ? [row]
              : prev?.status === "ready"
                ? prev.data
                : undefined;
          next =
            held === undefined
              ? { status: "error", error: result.error, refetch }
              : { status: "error", error: result.error, stale: held, refetch };
          break;
        }
      }
      if (next === prev) continue;
      if (
        lag !== null &&
        next.status !== "loading" &&
        (prev === undefined || prev.status === "loading")
      ) {
        const w = this.wants.get(k);
        if (w !== undefined) {
          for (const rowKey of w.rowKeys.keys()) {
            const a = lag.answered(ck, rowKey, now);
            if (a !== null) {
              firsts.push([rowKey, id, a[0], lagMs(now - w.at), a[1]]);
            }
          }
        }
      }
      this.answers.set(k, next);
      for (const l of [...(this.listeners.get(k) ?? [])]) l();
    }
    if (lag === null) return;
    const answeredTuple =
      tuple !== null && !tuple.done && result.status !== "loading";
    if (answeredTuple) tuple.done = true;
    if (!answeredTuple && firsts.length === 0) return;
    lag.log({
      k: "tuple",
      src: ck,
      status: result.status,
      // The tuple's ids, and how many of them were answered before it
      // started (loaded again whole: the set moved).
      n: ids.length,
      reloaded: tuple?.reloaded ?? null,
      // The tuple handed to its read → this answer.
      ms: tuple === null ? null : lagMs(now - tuple.since),
      rows: firsts,
    });
  }

  private wantedMoved(): void {
    this.snapshot = [...this.wanted.values()].map(({ collection, ids }) => ({
      collection,
      ids: [...ids.keys()].sort(),
    }));
    for (const l of [...this.wantedListeners]) l();
  }
}

function memberKey(ck: string, id: string): string {
  return `${ck}\u0000${id}`;
}

/** A list's row reads: which of its rows are on screen, and its batch. */
interface RowsHost {
  gate: RowReadGate;
  batch: RowBatch;
}

const RowsHostContext = createContext<RowsHost | null>(null);

/** The batch of the list this subtree is drawn in — `null` outside every list. */
export function useRowBatch(): RowBatch | null {
  return useContext(RowsHostContext)?.batch ?? null;
}

/**
 * The host of a list's row reads: `onScreen` is the set of row keys the list
 * has on screen (`null`: not measured yet — every row's reads wait for the
 * measurement), and `onReaders` is called once, when a live read is first
 * drawn in one of its rows (the list starts measuring then: a list whose
 * rows read nothing watches nothing). Each row is drawn under
 * {@link LiveRowScope}; the batch's reads are drawn here, beside `children`.
 */
export function LiveRowsHost({
  onScreen,
  onReaders,
  children,
}: {
  onScreen: ReadonlySet<string> | null;
  onReaders: () => void;
  children: ReactNode;
}): ReactNode {
  const [host] = useState(() => {
    const gate = createRowReadGate();
    const lag = rowReadLagOn() ? new RowReadLag() : null;
    return { gate, batch: new RowBatch(lag), setOnScreen: gate.set, lag };
  });
  const read = useSyncExternalStore(
    host.gate.subscribeRead,
    host.gate.isRead,
    host.gate.isRead,
  );
  useEffect(() => {
    if (read) onReaders();
  }, [read, onReaders]);
  // In the commit: a row's scope reads the gate in render, so the set it
  // reads must be the one this render was given before any row re-renders.
  useLayoutEffect(() => {
    host.lag?.published(onScreen);
    host.setOnScreen(onScreen);
  }, [host, onScreen]);
  const wanted = useSyncExternalStore(
    host.batch.subscribeWanted,
    host.batch.wantedNow,
    host.batch.wantedNow,
  );
  return (
    <RowsHostContext.Provider value={host}>
      <RowReadLagContext.Provider value={host.lag}>
        {children}
      </RowReadLagContext.Provider>
      {wanted.flatMap((w) =>
        chunksOf(w.ids, w.collection.rows.point.maxIds).map((ids, i) => (
          <BatchRead
            key={`${w.collection.key}\u0000${i}`}
            batch={host.batch}
            collection={w.collection}
            ids={ids}
          />
        )),
      )}
    </RowsHostContext.Provider>
  );
}

/**
 * Draws `children` as the row keyed `rowKey` of the enclosing
 * {@link LiveRowsHost}'s list: its reads are held while the row is off
 * screen, and its `useLive(c, { id })` reads join the list's batch. A view
 * drawn with no list host around it (a view's own unit test, rendered without
 * its DataView body) has no screen to follow: its rows read as any subtree.
 */
export function LiveRowScope({
  rowKey,
  children,
}: {
  rowKey: string;
  children: ReactNode;
}): ReactNode {
  const host = useContext(RowsHostContext);
  if (host === null) return children;
  return (
    <RowReadScope gate={host.gate} rowKey={rowKey}>
      {children}
    </RowReadScope>
  );
}

/** One `{ ids }` read of a batch's collection, published to the batch. */
function BatchRead({
  batch,
  collection,
  ids,
}: {
  batch: RowBatch;
  collection: AnyRowsCollection;
  ids: readonly string[];
}): null {
  // The id set's own read — the writes predicted on its rows drawn
  // (`./row-overlay`), so a member draws its row as is.
  const result = useLive(collection, { ids }) as ResourceResult<
    readonly unknown[]
  >;
  // The `row-reads` measurement: when this slot's id set last changed.
  const tuple = useRef<TupleTiming | null>(null);
  useEffect(() => {
    let timing: TupleTiming | null = null;
    if (batch.lag !== null) {
      const key = ids.join("\n");
      if (tuple.current?.key !== key) {
        tuple.current = {
          key,
          since: performance.now(),
          reloaded: batch.answeredCount(collection.key, ids),
          done: false,
        };
      }
      timing = tuple.current;
    }
    batch.publish(collection, ids, result, timing);
  }, [batch, collection, ids, result]);
  return null;
}

function chunksOf(
  ids: readonly string[],
  size: number,
): readonly (readonly string[])[] {
  if (ids.length <= size) return [ids];
  const out: string[][] = [];
  for (let i = 0; i < ids.length; i += size) out.push(ids.slice(i, i + size));
  return out;
}

/**
 * A member's read of `id` from `batch` (`null` id: nothing wanted): the
 * answer the batch holds for it — or, while nothing is wanted (its row is
 * off screen: held) or the batch has no answer yet, the last answer this
 * member had for that id, else `loading`.
 */
export function useBatchedRow(
  batch: RowBatch | null,
  collection: AnyRowsCollection,
  id: string | null,
  wanting: boolean,
): RowAnswer {
  const ck = collection.key;
  const rowKey = useRowReadScope()?.rowKey;
  useEffect(() => {
    if (batch === null || id === null || !wanting) return;
    return batch.want(collection, id, rowKey);
  }, [batch, collection, id, wanting, rowKey]);
  const subscribe = useCallback(
    (onChange: () => void) =>
      batch === null || id === null
        ? () => {}
        : batch.subscribe(ck, id, onChange),
    [batch, ck, id],
  );
  const read = () =>
    batch === null || id === null ? undefined : batch.read(ck, id);
  const answer = useSyncExternalStore(subscribe, read, read);
  // The last answer this member drew for its id: what it keeps showing while
  // it has none better — held (its row off screen), and back on screen until
  // the new set answers (a `loading` never replaces a known one). A member
  // mounted anew draws the batch's kept answer for a released id instead.
  const [kept, setKept] = useState<{ id: string; answer: RowAnswer } | null>(
    null,
  );
  const known = kept !== null && kept.id === id ? kept.answer : undefined;
  const shown =
    answer === undefined || (answer.status === "loading" && known !== undefined)
      ? known
      : answer;
  if (shown !== undefined && id !== null && shown !== known) {
    setKept({ id, answer: shown });
  }
  return shown ?? LOADING;
}

const LOADING: RowAnswer = {
  status: "loading",
  refetch: () => Promise.resolve(),
};
