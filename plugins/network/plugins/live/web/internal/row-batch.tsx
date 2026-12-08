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
// The set follows the screen, laid out in CHUNKS that keep what they loaded
// (task-1796764299-chucl5, research/2026-12-08-network-row-batch-stable-chunks.md):
// each collection's ids are split into chunks, each chunk one `{ ids }`
// tuple. An id newly wanted joins the OPEN chunk — the newest, while none of
// its answers has landed (it loaded nothing, so growing it reloads nothing)
// — else a new one, so the ids one near-set publish adds share one load. An
// id released stays a (dead) member of its chunk, which keeps its tuple; a
// chunk whose members are all released is dropped. So adding or removing an
// id never reloads an id loaded and still wanted, and a row scrolled back to
// while its chunk lives is revived in place, no load at all. Two bounds keep
// D27 (what a list reads is bounded by the rows near the screen): dead
// members at most `max(live, DEAD_SLACK)` per collection, and at most
// `MAX_CHUNKS` chunks — past either, the worst chunk is dropped and its live
// ids move to the open chunk (reloaded: the price of the bound, counted by
// the `row-reads` log like any reload).
//
// A row whose id was already answered keeps that answer while its tuple
// loads, so a row on screen never flashes back to loading when another row
// scrolls in. An id nobody reads any more keeps its last answer in a bounded
// LRU (`RELEASED_ANSWERS_MAX`), refreshed while it is still a dead member of
// a live chunk: a row scrolled back to — remounted, or back on screen —
// draws it at once. A known earlier answer, live again within one round
// trip; an id never answered still starts as loading.

/**
 * How many tuples (chunks) one collection's batch holds at most: past it, a
 * new chunk folds in the live ids of the chunk with the fewest.
 */
export const MAX_CHUNKS = 16;

/**
 * Released ids a collection's chunks may still hold beside its live ones:
 * at most `max(live, DEAD_SLACK)` before the chunk holding the most is
 * dropped.
 */
export const DEAD_SLACK = 32;

/**
 * How many released ids' last answers a list's batch keeps, across its
 * collections: the rows a reader is likely to scroll back to. A count, never
 * a time: a list left alone holds what it held.
 */
export const RELEASED_ANSWERS_MAX = 1000;

/** One row's answer, as the `:rows` read of its one id would be: `[row]` or `[]`. */
type RowAnswer = ResourceResult<readonly unknown[]>;

/** One `{ ids }` tuple's result. */
type RowsResult = ResourceResult<readonly unknown[]>;

// biome-ignore lint/suspicious/noExplicitAny: a batch holds collections of every row type; each member reads its own back by its collection.
type AnyRowsCollection = LiveRowsCollection<any>;

/** One tuple a batch reads: a chunk of a collection's ids, in a stable order. */
export interface BatchWanted {
  collection: AnyRowsCollection;
  /** The chunk's key, stable while it lives (its read keeps its component). */
  slot: number;
  ids: readonly string[];
}

/** One `{ ids }` tuple of a collection: its members, live or released. */
interface Chunk {
  slot: number;
  members: Set<string>;
  /** Members still wanted. */
  live: number;
  /**
   * An answer of its tuple over every member has landed: it is sealed (never
   * grows again — growing it would load what it loaded).
   */
  answered: boolean;
  /**
   * Its tuple's last answer and the ids it was over: what an id revived in
   * place re-derives its answer from (its kept one may have been evicted).
   */
  last: { ids: ReadonlySet<string>; result: RowsResult } | null;
}

/** A collection's wanted ids (refcounted) and the chunks they are read in. */
interface CollectionRead {
  collection: AnyRowsCollection;
  counts: Map<string, number>;
  chunks: Chunk[];
  chunkOf: Map<string, Chunk>;
  /** Released members across its chunks. */
  dead: number;
}

/**
 * The rows the members of one list read by id, per collection: who wants
 * which id (refcounted), and the answer each id last had.
 */
export class RowBatch {
  private readonly wanted = new Map<string, CollectionRead>();
  private nextSlot = 0;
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
  /**
   * The `row-reads` measurement: ids wanted again whose only answer is a
   * kept one (no tuple read them), until a tuple answers them.
   */
  private readonly revivedKeys = new Set<string>();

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
    let read = this.wanted.get(ck);
    if (read === undefined) {
      read = {
        collection,
        counts: new Map(),
        chunks: [],
        chunkOf: new Map(),
        dead: 0,
      };
      this.wanted.set(ck, read);
    }
    const entry = read;
    const n = entry.counts.get(id) ?? 0;
    entry.counts.set(id, n + 1);
    if (n === 0) {
      // Wanted again: its last answer is the batch's answer until its
      // tuple answers (kept over that tuple's loading).
      const k = memberKey(ck, id);
      const kept = this.released.get(k);
      if (kept !== undefined) {
        this.released.delete(k);
        this.answers.set(k, kept);
        this.noteRevived(ck, id, rowKey);
      }
      const chunk = entry.chunkOf.get(id);
      if (kept !== undefined && chunk === undefined && this.lag !== null)
        this.revivedKeys.add(k);
      if (chunk !== undefined) {
        // Still a member of a live chunk: revived in place, no new tuple.
        chunk.live += 1;
        entry.dead -= 1;
        // Its answer is re-derived from the chunk's last one (the kept
        // answer is a bounded LRU entry, which may be gone).
        const last = chunk.last;
        if (last !== null && last.ids.has(id))
          this.publish(collection, chunk.slot, [id], last.result);
      } else {
        this.place(entry, id);
        this.wantedMoved();
      }
    }
    return () => {
      untrack?.();
      const left = (entry.counts.get(id) ?? 1) - 1;
      if (left > 0) {
        entry.counts.set(id, left);
        return;
      }
      entry.counts.delete(id);
      this.revivedKeys.delete(memberKey(ck, id));
      // Nobody reads it any more: its answer is kept as released (a known
      // answer only — a loading one says nothing).
      const k = memberKey(ck, id);
      const last = this.answers.get(k);
      this.answers.delete(k);
      if (last !== undefined && last.status !== "loading")
        this.keepReleased(k, last);
      // It stays a member of its chunk (its tuple unchanged) until the
      // chunk empties or a bound drops it.
      const chunk = entry.chunkOf.get(id);
      if (chunk === undefined) return;
      chunk.live -= 1;
      entry.dead += 1;
      let moved = false;
      if (chunk.live === 0) {
        this.dropChunk(entry, chunk);
        moved = true;
      }
      while (entry.dead > Math.max(entry.counts.size, DEAD_SLACK)) {
        const worst = mostBy(entry.chunks, (c) => c.members.size - c.live);
        if (worst === undefined) break;
        this.rehome(entry, worst);
        moved = true;
      }
      if (entry.chunks.length === 0 && entry.counts.size === 0) {
        if (this.wanted.get(ck) === entry) this.wanted.delete(ck);
      }
      if (moved) this.wantedMoved();
    };
  }

  /** Adds `id` (wanted, in no chunk) to the open chunk, or a new one. */
  private place(entry: CollectionRead, id: string): void {
    const maxIds = entry.collection.rows.point.maxIds;
    if (entry.counts.size > MAX_CHUNKS * maxIds) {
      throw new Error(
        `RowBatch: ${entry.counts.size} ids of ${entry.collection.key} wanted at once, past ${MAX_CHUNKS} tuples of ${maxIds} (MAX_CHUNKS × maxIds) — a list's row reads are bounded by the rows near its screen`,
      );
    }
    const last = entry.chunks.at(-1);
    if (last === undefined || last.answered || last.members.size >= maxIds) {
      this.openChunk(entry);
      this.place(entry, id);
      return;
    }
    last.members.add(id);
    last.live += 1;
    entry.chunkOf.set(id, last);
  }

  /**
   * A new chunk at the end of `entry`'s; past `MAX_CHUNKS`, the chunk with
   * the fewest live ids is dropped and they move into the new one.
   */
  private openChunk(entry: CollectionRead): void {
    const folded =
      entry.chunks.length >= MAX_CHUNKS
        ? mostBy(entry.chunks, (c) => -c.live)
        : undefined;
    if (folded !== undefined) this.dropChunk(entry, folded);
    const chunk: Chunk = {
      slot: this.nextSlot++,
      members: new Set(),
      live: 0,
      answered: false,
      last: null,
    };
    entry.chunks.push(chunk);
    if (folded !== undefined) {
      for (const id of folded.members) {
        if (entry.counts.has(id)) this.place(entry, id);
      }
    }
  }

  /** Drops `chunk` and moves its live ids into the open chunk. */
  private rehome(entry: CollectionRead, chunk: Chunk): void {
    this.dropChunk(entry, chunk);
    for (const id of chunk.members) {
      if (entry.counts.has(id)) this.place(entry, id);
    }
  }

  private dropChunk(entry: CollectionRead, chunk: Chunk): void {
    const i = entry.chunks.indexOf(chunk);
    if (i >= 0) entry.chunks.splice(i, 1);
    for (const id of chunk.members) {
      if (entry.chunkOf.get(id) === chunk) entry.chunkOf.delete(id);
    }
    entry.dead -= chunk.members.size - chunk.live;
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
   * what a new tuple over them loads again — and how many of those hold only
   * a kept answer (revived: no tuple read them). The `row-reads` measurement.
   */
  answeredCount(
    ck: string,
    ids: readonly string[],
  ): { reloaded: number; revived: number } {
    let reloaded = 0;
    let revived = 0;
    for (const id of ids) {
      const k = memberKey(ck, id);
      const a = this.answers.get(k);
      if (a === undefined || a.status === "loading") continue;
      reloaded += 1;
      if (this.revivedKeys.has(k)) revived += 1;
    }
    return { reloaded, revived };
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
    /** The chunk whose tuple answered (`BatchWanted.slot`). */
    slot: number,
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
    const entry = this.wanted.get(ck);
    const answering = entry?.chunks.find((c) => c.slot === slot);
    if (answering !== undefined && result.status !== "loading") {
      const over = new Set(ids);
      answering.last = { ids: over, result };
      // An answer over every member seals the chunk: what it loaded is never
      // loaded again. One over fewer (the chunk grew since) leaves it open:
      // the tuple over all of them loads next and seals it.
      if ([...answering.members].every((m) => over.has(m)))
        answering.answered = true;
    }
    for (const id of ids) {
      const chunk = entry?.chunkOf.get(id);
      const k = memberKey(ck, id);
      // A released member of a live chunk: its kept answer stays fresh
      // (refreshed in place, its LRU position unchanged), so a row scrolled
      // back to draws the chunk's latest. Anyone else wants no answer.
      const wanted = entry?.counts.has(id) === true;
      const releasedHere = !wanted && chunk !== undefined;
      if (!wanted && !releasedHere) continue;
      const prev = wanted ? this.answers.get(k) : this.released.get(k);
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
      if (releasedHere) {
        if (next.status === "loading") continue;
        if (this.released.has(k)) this.released.set(k, next);
        else this.keepReleased(k, next);
        for (const l of [...(this.listeners.get(k) ?? [])]) l();
        continue;
      }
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
      if (next.status !== "loading") this.revivedKeys.delete(k);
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
      revived: tuple?.revived ?? null,
      // The tuple handed to its read → this answer.
      ms: tuple === null ? null : lagMs(now - tuple.since),
      rows: firsts,
    });
  }

  private wantedMoved(): void {
    this.snapshot = [...this.wanted.values()].flatMap(
      ({ collection, chunks }) =>
        chunks.map((chunk) => ({
          collection,
          slot: chunk.slot,
          ids: [...chunk.members].sort(),
        })),
    );
    for (const l of [...this.wantedListeners]) l();
  }
}

/** The first of `items` with the largest `score`; `undefined` when empty. */
function mostBy<T>(
  items: readonly T[],
  score: (item: T) => number,
): T | undefined {
  let best: T | undefined;
  let bestScore = -Infinity;
  for (const item of items) {
    const s = score(item);
    if (s > bestScore) {
      best = item;
      bestScore = s;
    }
  }
  return best;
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
      {wanted.map((w) => (
        <BatchRead
          key={w.slot}
          batch={host.batch}
          collection={w.collection}
          slot={w.slot}
          ids={w.ids}
        />
      ))}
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
  slot,
  ids,
}: {
  batch: RowBatch;
  collection: AnyRowsCollection;
  slot: number;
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
          ...batch.answeredCount(collection.key, ids),
          done: false,
        };
      }
      timing = tuple.current;
    }
    batch.publish(collection, slot, ids, result, timing);
  }, [batch, collection, slot, ids, result]);
  return null;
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
