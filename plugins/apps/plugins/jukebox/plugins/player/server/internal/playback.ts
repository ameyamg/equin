import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { currentTxId, type DbExecutor } from "@plugins/database/server";
import {
  applyPageGone,
  applyPlayerOp,
  applyQueueOp,
  EMPTY_QUEUE,
  queueWindowOf,
  type ActivePlayer,
  type JukeboxPlayerOpBody,
  type JukeboxQueueOpBody,
  type Playback,
  type QueueOutcome,
  type QueueState,
} from "../../core";
import { _jukeboxPlayback } from "./tables";

// The shared playback's reads and writes. Every write locks the one row
// (`FOR UPDATE`), steps it with the core's pure functions, writes it back with
// the revision moved, and answers the transaction's id — the ack token a page
// awaits before it acts on the new state (`useAwaitResourceWrite`).

/** The playback as every page reads it; nothing played yet is the empty queue. */
export async function loadPlayback(db: NodePgDatabase): Promise<Playback> {
  const [row] = await db.select().from(_jukeboxPlayback);
  return {
    revision: row?.revision ?? 0,
    queue: queueWindowOf(row?.queue ?? EMPTY_QUEUE),
    active: row?.active ?? null,
  };
}

/** Whether page `pageId` is the active page. */
export async function holdsPlace(
  db: NodePgDatabase,
  pageId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ active: _jukeboxPlayback.active })
    .from(_jukeboxPlayback);
  return row?.active?.pageId === pageId;
}

interface Locked {
  readonly queue: QueueState;
  readonly active: ActivePlayer | null;
}

/** The row, locked for this transaction — created on the first write. */
async function lockRow(tx: DbExecutor): Promise<Locked> {
  const read = () => tx.select().from(_jukeboxPlayback).for("update");
  const [row] = await read();
  if (row !== undefined) return row;
  await tx
    .insert(_jukeboxPlayback)
    .values({ singleton: true, queue: EMPTY_QUEUE, active: null })
    .onConflictDoNothing();
  const [created] = await read();
  if (created === undefined) {
    throw new Error("jukebox_playback: the row was not created");
  }
  return created;
}

async function writeRow(
  tx: DbExecutor,
  set: { queue?: QueueState; active?: ActivePlayer | null },
): Promise<string> {
  await tx.update(_jukeboxPlayback).set({
    ...set,
    revision: sql`${_jukeboxPlayback.revision} + 1`,
  });
  return currentTxId(tx);
}

/**
 * Move the queue. When it runs out (`end`), the page playing it is marked
 * paused, so a page other than the one that asked stops too.
 */
export async function writeQueueOp(
  db: NodePgDatabase,
  body: JukeboxQueueOpBody,
): Promise<{ outcome: QueueOutcome; watermark: string | null }> {
  return db.transaction(async (tx) => {
    const row = await lockRow(tx);
    const step = applyQueueOp(row.queue, body.op, body.autoplay);
    if (step.outcome === "unchanged") {
      return { outcome: step.outcome, watermark: null };
    }
    const stops = step.outcome === "end" && row.active?.playing === true;
    const watermark = await writeRow(tx, {
      queue: step.state,
      ...(stops && row.active !== null
        ? {
            active: {
              ...row.active,
              playing: false,
              changedBy: body.pageId,
            },
          }
        : {}),
    });
    return { outcome: step.outcome, watermark };
  });
}

/** A page's word about the playing page. `now`: epoch ms. */
export async function writePlayerOp(
  db: NodePgDatabase,
  body: JukeboxPlayerOpBody,
  now: number,
): Promise<{ watermark: string | null }> {
  return db.transaction(async (tx) => {
    const row = await lockRow(tx);
    const step = applyPlayerOp(row.active, body.pageId, body.op, now);
    if (step.kind === "unchanged") return { watermark: null };
    return { watermark: await writeRow(tx, { active: step.active }) };
  });
}

/**
 * The server lost page `pageId`'s live connection: if it is the page playing,
 * it now reads paused (`applyPageGone`). `now`: epoch ms.
 */
export async function writePageGone(
  db: NodePgDatabase,
  pageId: string,
  now: number,
): Promise<{ watermark: string | null }> {
  return db.transaction(async (tx) => {
    const row = await lockRow(tx);
    const step = applyPageGone(row.active, pageId, now);
    if (step.kind === "unchanged") return { watermark: null };
    return { watermark: await writeRow(tx, { active: step.active }) };
  });
}
