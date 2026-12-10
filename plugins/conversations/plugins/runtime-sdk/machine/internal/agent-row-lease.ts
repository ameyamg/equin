import { createKeyedMutex } from "@plugins/packages/plugins/keyed-mutex/core";
import { runTracked } from "@plugins/infra/plugins/runtime-profiler/core";
import { recordReport } from "@plugins/reports/plugins/engine/server";
import {
  advanceAgentCursor,
  readAgentRow,
  readAgentRows,
  resetAgentRow,
  updateAgentRow,
  type AgentRow,
} from "../../server/internal/rows";
import type { ReadPosition } from "../../server/internal/read-position";

// The one writer of each agent's `conversations_ext_sdk_agent` row. Every
// write — the consumer's projection after a batch, a launch preparing the row,
// a relaunch naming its session — runs under the agent's lease, one at a time,
// and the lease holds the row as last written. So a catch-up starts from the
// row in memory instead of re-reading it per batch, and no launch write can
// land between a catch-up's read and its write (before, a catch-up that read
// the row just ahead of a relaunch wrote the predecessor's `sessionId` back
// over the relaunch's).
//
// Sound only because this process is the row's sole writer: the runtime is
// served by one backend per DB (a worktree's DB is its own fork), and nothing
// else updates the table.
//
// Only a writer's lease starts holding a row, and the consumer releases it after
// a catch-up of an agent it no longer follows — so what is held is bounded by
// the agents running (and launching), not by every conversation caught up.
//
// A move of the cursor alone (`advance`: a batch that changed nothing but how
// far the events were read) is held, not written at once: it is written with
// the row's next write, or at most `CURSOR_FLUSH_MS` later, or when the row is
// released. Most batches are such moves — assistant text, tool calls and
// results (2026-12-10 03:00–03:50 UTC on main: 16,362 of 17,701 batches) —
// and each was its own UPDATE, ~17k an hour. A restart that finds the stored
// cursor behind reads those lines again, and they are safe to replay: they
// moved nothing but the cursor and ran no effect, so applying them again
// writes the same projection. What `advance` takes is typed to the cursor and
// the read position, so nothing else can be held unwritten.

/**
 * How long a held cursor move may stay unwritten: a crashed backend's
 * successor re-reads at most this much of an agent's events.
 */
export const CURSOR_FLUSH_MS = 10_000;

/** A cursor move: the only part of a row `advance` holds unwritten. */
export interface CursorMove {
  cursorSeq: number;
  eventsPosition: ReadPosition | null;
}

/** The agent's row under its lease: read it, write it, or stop holding it. */
export interface AgentRowLease {
  /** The row as last written (or read, or advanced); null before its first `create`. */
  readonly row: AgentRow | null;
  /**
   * Write `patch` (with any cursor move still held) and hold the row as
   * written. Null when the row is gone (its conversation was deleted) —
   * nothing is held then.
   */
  update(patch: Partial<AgentRow>): Promise<AgentRow | null>;
  /**
   * Move the cursor only: held now, written with the next write, within
   * {@link CURSOR_FLUSH_MS}, or on release. Only for lines that moved nothing
   * else and ran no effect — what a restart may safely read again.
   */
  advance(move: CursorMove): void;
  /** Write a fresh row (the empty projection, cursor 0) and hold it. */
  reset(worktreePath: string, sessionId: string): Promise<AgentRow>;
  /** Write any held cursor move, then stop holding the row: the next lease reads it from the DB again. */
  release(): Promise<void>;
}

/** The row store a set of leases writes through (the DB's, or a test's). */
export interface AgentRowStore {
  read(id: string): Promise<AgentRow | null>;
  readMany(ids: readonly string[]): Promise<Map<string, AgentRow>>;
  update(
    id: string,
    prev: AgentRow,
    patch: Partial<AgentRow>,
  ): Promise<AgentRow | null>;
  reset(id: string, worktreePath: string, sessionId: string): Promise<AgentRow>;
  /** Store a cursor move alone, only where it moves the stored cursor forward. */
  advance(id: string, move: CursorMove): Promise<void>;
}

export interface AgentRowLeases {
  lease<T>(id: string, fn: (lease: AgentRowLease) => Promise<T>): Promise<T>;
  current(id: string): Promise<AgentRow | null>;
  currentMany(ids: readonly string[]): Promise<Map<string, AgentRow>>;
}

export function createAgentRowLeases(opts: {
  store: AgentRowStore;
  flushAfterMs: number;
  /** A timed write of a held cursor move threw; the move stays held. */
  onFlushFailure: (id: string, err: unknown) => Promise<void>;
}): AgentRowLeases {
  const { store } = opts;
  const mutex = createKeyedMutex("runtime-sdk.agent-row");
  const held = new Map<string, AgentRow>();
  /** Cursor moves held but not written yet. */
  const owed = new Map<string, CursorMove>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  function clearTimer(id: string): void {
    const timer = timers.get(id);
    if (timer === undefined) return;
    clearTimeout(timer);
    timers.delete(id);
  }

  /** Write `patch` plus what is owed; the caller holds the lease. */
  async function write(
    id: string,
    prev: AgentRow,
    patch: Partial<AgentRow>,
  ): Promise<AgentRow | null> {
    const move = owed.get(id);
    const row = await store.update(id, prev, { ...move, ...patch });
    // Only what was owed when the write started is paid: the lease is held, so
    // nothing advanced in between.
    owed.delete(id);
    clearTimer(id);
    if (row) held.set(id, row);
    else held.delete(id);
    return row;
  }

  /**
   * Write the owed move alone, if any; the caller holds the lease. Forward
   * only (`store.advance`): a backend still running beside its successor (a
   * main switch) must not set the stored cursor behind the successor's write.
   */
  async function payOwed(id: string): Promise<void> {
    const move = owed.get(id);
    if (!move) return;
    await store.advance(id, move);
    owed.delete(id);
    clearTimer(id);
  }

  function scheduleFlush(id: string): void {
    if (timers.has(id)) return;
    const timer = setTimeout(() => {
      timers.delete(id);
      // A failed write leaves the move owed: the row's next write, its next
      // advance's flush, or its release carries it.
      void runTracked("runtime-sdk:cursor-flush", () =>
        mutex.run(id, () => payOwed(id)),
      ).catch((err: unknown) => opts.onFlushFailure(id, err));
    }, opts.flushAfterMs);
    // Never what keeps a process up: the stored cursor may lag by design.
    timer.unref();
    timers.set(id, timer);
  }

  return {
    lease(id, fn) {
      return mutex.run(id, async () => {
        if (!held.has(id)) {
          const row = await store.read(id);
          if (row) held.set(id, row);
        }
        return fn({
          get row() {
            return held.get(id) ?? null;
          },
          async update(patch) {
            const prev = held.get(id);
            // Nothing held is no row: the lease read it on entry.
            if (!prev) return null;
            return write(id, prev, patch);
          },
          advance(move) {
            const prev = held.get(id);
            if (!prev) {
              throw new Error(
                `SDK agent ${id}: its cursor was advanced with no row held`,
              );
            }
            held.set(id, { ...prev, ...move });
            owed.set(id, move);
            scheduleFlush(id);
          },
          async reset(worktreePath, sessionId) {
            // A fresh row starts its own cursor: a move owed on the old one
            // is void.
            owed.delete(id);
            clearTimer(id);
            const row = await store.reset(id, worktreePath, sessionId);
            held.set(id, row);
            return row;
          },
          async release() {
            await payOwed(id);
            held.delete(id);
          },
        });
      });
    },

    async current(id) {
      return (
        held.get(id) ??
        mutex.run(id, async () => held.get(id) ?? (await store.read(id)))
      );
    },

    async currentMany(ids) {
      const out = new Map<string, AgentRow>();
      const missing: string[] = [];
      for (const id of ids) {
        const row = held.get(id);
        if (row) out.set(id, row);
        else missing.push(id);
      }
      for (const [id, row] of await store.readMany(missing)) out.set(id, row);
      return out;
    },
  };
}

const leases = createAgentRowLeases({
  store: {
    read: readAgentRow,
    readMany: readAgentRows,
    update: updateAgentRow,
    reset: resetAgentRow,
    advance: advanceAgentCursor,
  },
  flushAfterMs: CURSOR_FLUSH_MS,
  onFlushFailure: async (id, err) => {
    await recordReport({
      kind: "crash",
      source: "server-caught",
      message: `SDK agent ${id}: its held event cursor could not be written, so it stays held until the row's next write — ${err instanceof Error ? err.message : String(err)}`,
      data: {
        errorType: "SdkCursorFlushFailed",
        label: "runtime-sdk.events",
      },
    });
  },
});

/**
 * Run `fn` as the agent's row's only writer: once every earlier lease of the
 * same agent settled, with the row loaded (from memory, else one read).
 */
export function leaseAgentRow<T>(
  id: string,
  fn: (lease: AgentRowLease) => Promise<T>,
): Promise<T> {
  return leases.lease(id, fn);
}

/**
 * The agent's current row: the held one (the last committed write or held
 * cursor move, so reading it needs no lease), else read after the writes in
 * flight — and not held: only a writer's lease starts holding a row.
 */
export function currentAgentRow(id: string): Promise<AgentRow | null> {
  return leases.current(id);
}

/**
 * Many agents' current rows: the held ones from memory, the rest in one read
 * (not held — a plain read, as current as the DB).
 */
export function currentAgentRows(
  ids: readonly string[],
): Promise<Map<string, AgentRow>> {
  return leases.currentMany(ids);
}
