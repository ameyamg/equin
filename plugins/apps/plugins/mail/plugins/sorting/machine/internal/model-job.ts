import { z } from "zod";
import { defineJob, type JobCtx } from "@plugins/infra/plugins/jobs/server";
import { heldAtClaudeLimit } from "@plugins/conversations/plugins/runtime-sdk/machine";
import {
  ClaudeCliError,
  ClaudeOutputError,
} from "@plugins/infra/plugins/claude-cli/server";
import { checkLaunchReadiness } from "@plugins/infra/plugins/claude-cli/plugins/availability/server";
import { requireModel } from "@plugins/conversations/plugins/model-provider/core";
import { getModelCatalog } from "@plugins/conversations/plugins/model-provider/plugins/catalog/server";
import {
  mailCache,
  MailThreadUnavailableError,
} from "@plugins/apps/plugins/mail/plugins/cache/server";
import type {
  MessageContent,
  ThreadSummary,
} from "@plugins/apps/plugins/mail/plugins/provider/core";
import { sortingEnabled } from "../../server/internal/deriver";
import {
  accountAddress,
  anyQueued,
  batchItems,
  dropMessages,
  dropThread,
  nextBatch,
  outcomeOf,
  recordBatchFailure,
  requeueFailed,
  writeOutcomes,
  type FailedRequeue,
  type ModelLane,
  type QueuedSort,
} from "../../server/internal/stage2";
import { askFingerprint } from "../../server/internal/model-input";
import { userZone } from "../../server/internal/zone";
import { callModel } from "./model-call";
import {
  blockReason,
  noteClaudeReadiness,
  noteReadWait,
  notifySortingStatus,
} from "./status";

// Stage 2's model call (Mail v2 design §1, "The model call"): one batch of
// up to 8 queued messages per run — Haiku, no tools, the answer a zod schema
// (`runClaudePrint({ output })`). A run that left messages queued enqueues
// the next, so the queue drains one call at a time with no loop holding a
// slot. A usage limit is waited out by `heldAtClaudeLimit` (no attempt
// spent); Claude Code not ready stops the drain (its ready signal restarts
// it, `onClaudeCodeReady` in the barrel).

/** How long the queue may sit still before a batch goes, and at most since its first message. */
const SETTLE_QUIET_MS = 3_000;
const SETTLE_MAX_WAIT_MS = 15_000;

export const mailSortingModelJob = defineJob({
  name: "mail-sorting.model",
  description:
    "Asks a small model to sort every received mail: its bundle, whether it needs you, and the one fact it carries (a code, a bill, a booking).",
  // seconds: one model call bounded by MODEL_TIMEOUT_MS, and stored or
  // speculative-priority mail reads.
  hold: "seconds",
  input: z.object({}),
  event: z.never(),
  // One drain, settled: the enrichment run queues a thread every read or so,
  // and an enqueue per thread made one call per message — or, with runs in
  // parallel, the same messages in several calls (seen on the real account:
  // one message sent 6 times). A short quiet window lets the queue fill a
  // batch; `serial` keeps one call at a time (each run takes the longest
  // queued, so two at once would take the same ones).
  dedup: {
    key: () => "drain",
    settle: { quietMs: SETTLE_QUIET_MS, maxWaitMs: SETTLE_MAX_WAIT_MS },
  },
  serial: true,
  maxAttempts: 3,
  run: async ({ ctx }) => {
    if (await runLane(ctx, "old")) await mailSortingModelJob.enqueue({});
  },
});

/**
 * New mail's lane (design §2, the hold): messages the change sync learned
 * and held, sorted one call after another as they come — no settle window
 * (each second here is a second the mail stays hidden), its bodies read in
 * the sync tier, never behind old mail's speculative reads or batches. A
 * lane of its own, disjoint from the drain's (`held_until`), so the two run
 * side by side without taking the same messages.
 */
export const mailSortingModelNewJob = defineJob({
  name: "mail-sorting.model-new",
  description:
    "Asks a small model to sort mail that just arrived, while it is held back from the Inbox for up to 45 seconds, so it shows up already in its bundle.",
  // seconds: one model call bounded by MODEL_TIMEOUT_MS, and one
  // background-priority mail read.
  hold: "seconds",
  input: z.object({}),
  event: z.never(),
  // One pending run: mail landing while a call runs is taken by the next.
  dedup: { key: () => "new" },
  serial: true,
  maxAttempts: 3,
  run: async ({ ctx }) => {
    if (await runLane(ctx, "new")) await mailSortingModelNewJob.enqueue({});
  },
});

/** One run of a lane; answers whether messages are still queued in it. */
async function runLane(ctx: JobCtx, lane: ModelLane): Promise<boolean> {
  if (!sortingEnabled()) return false;
  try {
    return await sortOneBatch(ctx, lane);
  } finally {
    // A failed call wrote its attempts and errors too.
    notifySortingStatus();
  }
}

/** What the model is asked now (the prompt, the answer schema, the current Haiku). */
function currentAsk(): { model: string; ask: string } {
  const model = requireModel("haiku", getModelCatalog());
  return { model, ask: askFingerprint(model) };
}

/**
 * Puts the `failed` messages worth asking again back in the queue
 * (`requeueFailed`: those that failed under another ask than today's, and
 * with `calls`, those a failing call failed) and drains them.
 */
export async function retryFailed(
  scope: Omit<FailedRequeue, "ask">,
): Promise<void> {
  if (!sortingEnabled()) return;
  const threads = await requeueFailed({ ...scope, ask: currentAsk().ask });
  if (threads.length > 0) {
    mailCache.derivedChanged(threads);
    notifySortingStatus();
  }
  await kickIfQueued();
}

/**
 * Once a day, a message the model could not sort is asked again when that
 * can change the answer: a failing call (no change signal tells when
 * Claude Code answers again while it stays signed in), or an ask that moved
 * since it failed (a model the catalog swapped without a restart). One that
 * failed under today's ask stays failed — shown so, in the Inbox.
 */
export const mailSortingRetryFailedJob = defineJob({
  name: "mail-sorting.retry-failed",
  description:
    "Once a day, asks the model again about mail it could not sort, when its call had failed or what it is asked has changed since.",
  // instant: one update, then a kick of the drain.
  hold: "instant",
  input: z.object({}),
  event: z.never(),
  dedup: "singleton",
  schedule: { cron: "17 5 * * *" },
  maxAttempts: 3,
  run: async () => {
    await retryFailed({ calls: true });
  },
});

/**
 * Messages were just queued for the model: start (or keep) the drain — one
 * pending run at most — and re-read the health row, whose waiting count moved.
 */
export async function kickModel(): Promise<void> {
  await mailSortingModelJob.enqueue({});
  notifySortingStatus();
}

/** Messages were just queued in new mail's lane: start (or keep) it, and re-read the row. */
export async function kickModelNew(): Promise<void> {
  await mailSortingModelNewJob.enqueue({});
  notifySortingStatus();
}

/**
 * At boot (and when the switch turns on): what the last process left queued
 * is sorted. Nothing was queued here, so the row is not re-read: a re-read
 * at every boot read the same counts again (report-1796253420-rkr87a).
 */
export async function kickIfQueued(): Promise<void> {
  if (!sortingEnabled()) return;
  if (await anyQueued("new")) await mailSortingModelNewJob.enqueue({});
  if (await anyQueued("old")) await mailSortingModelJob.enqueue({});
}

/**
 * Each queued message's content and facts, by thread (one stored-body read
 * per thread). `unreadable`: Mail cannot read mail now (offline with the
 * body evicted, not connected) — the drain stops, spending nothing, until
 * its next kick (a thread queued, Claude Code ready, a restart).
 */
async function contentsOf(
  batch: readonly QueuedSort[],
  lane: ModelLane,
): Promise<
  | {
      ready: {
        sort: QueuedSort;
        content: MessageContent;
        summary: ThreadSummary;
      }[];
      me: string | null;
    }
  | "unreadable"
> {
  const byThread = new Map<string, QueuedSort[]>();
  for (const s of batch) {
    const list = byThread.get(s.threadId) ?? [];
    list.push(s);
    byThread.set(s.threadId, list);
  }
  const ready: {
    sort: QueuedSort;
    content: MessageContent;
    summary: ThreadSummary;
  }[] = [];
  const accountId = batch[0]!.accountId;
  for (const [threadId, sorts] of byThread) {
    let read;
    try {
      // New mail is read in the sync tier: it is hidden until sorted.
      read = await mailCache.threadContent(threadId, {
        priority: lane === "new" ? "background" : "speculative",
        // A read held by the provider's quota is shown as what the drain
        // waits on (the health row): an old-mail batch whose bodies were
        // evicted can wait minutes for Gmail's idle quota.
        waiting: noteReadWait,
      });
    } catch (err) {
      if (err instanceof MailThreadUnavailableError) {
        if (err.reason === "gone") {
          const moved = await dropThread(accountId, threadId);
          if (moved.length > 0) mailCache.derivedChanged(moved);
          continue;
        }
        return "unreadable";
      }
      throw err;
    }
    // `nextBatch` takes only the account Mail serves; one switched since
    // the batch was read is a fault, not something to sort on another's mail.
    if (read.accountId !== accountId)
      throw new Error(
        `mail sorting: thread ${threadId} was queued for account ${accountId}, read on ${read.accountId}`,
      );
    const missing: QueuedSort[] = [];
    for (const sort of sorts) {
      const content = read.content.messages.find(
        (m) => m.id === sort.messageId,
      );
      if (content === undefined) missing.push(sort);
      else ready.push({ sort, content, summary: read.summary });
    }
    const moved = await dropMessages(missing);
    if (moved.length > 0) mailCache.derivedChanged(moved);
  }
  return { ready, me: await accountAddress(accountId) };
}

/** Sorts one batch; answers whether messages are still queued. */
async function sortOneBatch(ctx: JobCtx, lane: ModelLane): Promise<boolean> {
  const readiness = await checkLaunchReadiness();
  noteClaudeReadiness(
    readiness.kind === "blocked" ? blockReason(readiness.block.kind) : null,
  );
  // Not ready: nothing spent, the drain waits for Claude Code's ready signal.
  if (readiness.kind === "blocked") return false;
  const batch = await nextBatch(lane);
  if (batch.length === 0) return false;
  const contents = await contentsOf(batch, lane);
  if (contents === "unreadable") return false;
  const { ready, me } = contents;
  if (ready.length === 0) return anyQueued(lane);
  const zone = userZone();
  const items = batchItems(ready, { me: me ?? "", zone });
  const { model, ask } = currentAsk();
  let answer;
  try {
    answer = await heldAtClaudeLimit(ctx, () => callModel(items));
  } catch (err) {
    if (!(err instanceof ClaudeCliError)) throw err;
    const kind = err instanceof ClaudeOutputError ? "output" : "call";
    const failed = await recordBatchFailure(
      items.map((i) => i.sort),
      err.message,
      kind,
      ask,
    );
    if (failed.length > 0) mailCache.derivedChanged(failed);
    // A call that failed is retried by the job's own attempts (a bound
    // around Claude Code, a third party); an unusable answer is not the
    // call's fault: the next run tries the batch again.
    if (kind === "call") throw err;
    return anyQueued(lane);
  }
  const bySort = new Map(answer.sorts.map((s) => [s.ref, s]));
  const threads = await writeOutcomes(
    items.map((item) => ({
      item,
      outcome: outcomeOf(item, bySort.get(item.message.ref), zone),
    })),
    model,
    ask,
  );
  mailCache.derivedChanged(threads);
  return anyQueued(lane);
}
