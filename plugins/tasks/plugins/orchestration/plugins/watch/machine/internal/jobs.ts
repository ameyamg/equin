import { z } from "zod";
import { and, eq, exists, isNull } from "drizzle-orm";
import { db, type DbExecutor } from "@plugins/database/server";
import { defineJob } from "@plugins/infra/plugins/jobs/server";
import { defineWarmup } from "@plugins/infra/plugins/warmup/server";
import { isMain } from "@plugins/infra/plugins/runtime-identity/core";
import {
  ConversationStatusSchema,
  TaskStatusSchema,
} from "@plugins/tasks/plugins/tasks-core/core";
import { listActiveConversations } from "@plugins/tasks/plugins/tasks-core/server";
import { isActiveStatus, isAgentBusy } from "@plugins/conversations/core";
import {
  automaticTurnComing,
  automaticTurnReadiness,
  submitAutomaticTurn,
} from "@plugins/conversations/plugins/automatic-turn/server";
import { treeDigest } from "@plugins/tasks/plugins/orchestration/plugins/tree-digest/server";
import {
  grantOf,
  mandateOf,
} from "@plugins/tasks/plugins/orchestration/plugins/mandate/server";
import { watchTree } from "@plugins/tasks/plugins/orchestration/plugins/watch/plugins/capabilities/core";
import { watchIdKind } from "../../core";
import {
  watchHandlerById,
  watchSourceById,
} from "../../server/internal/contributions";
import {
  claimDelivery,
  sendClaimedTurn,
  type DeliverPorts,
} from "../../server/internal/deliver";
import {
  enqueueOn,
  liveWatchesOnChain,
  refreshTaskManagers,
  takeOverTreeWatch,
  watchesOf,
} from "../../server/internal/queries";
import { evaluateQuiet } from "../../server/internal/quiet";
import { routeEvents } from "../../server/internal/route";
import {
  _taskWatches,
  _watchInbox,
  tasksManager,
} from "../../server/internal/tables";

// Every job here is main-only: a forked worktree DB inherits main's trigger
// rows and watches, so without the guard each worktree's worker would deliver
// the same events to the same agents (see `maybeLaunchTaskJob`).

const productionPorts: DeliverPorts = {
  // The watch is no PendingTurn contributor: every pending turn holds it.
  readiness: (conversationId, exec) =>
    automaticTurnReadiness(conversationId, { exec }),
  turnComing: automaticTurnComing,
  async submit(conversationId, turnId, text, onRecorded) {
    // Set inside the recording transaction, so it is true only when this call
    // wrote the ledger row (a duplicate id runs no hook).
    let recorded = false;
    const out = await submitAutomaticTurn(conversationId, {
      id: turnId,
      kind: "event",
      text,
      typedText: text,
      onRecorded: async (tx) => {
        await onRecorded(tx);
        recorded = true;
      },
    });
    if (out.kind === "not-found")
      throw new Error(`event turn: conversation ${conversationId} not found`);
    // An event never reopens a stopped agent: nothing was recorded, so the
    // rows stay undelivered for the re-run (see sendClaimedTurn).
    if (out.kind === "held") return { kind: "stopped" };
    return { kind: recorded ? "recorded" : "duplicate" };
  },
  async digest(conversationId) {
    return (await treeDigest({ conversationId }))?.text ?? null;
  },
  handler: watchHandlerById,
};

export const watchDeliverJob = defineJob({
  name: "watch.deliver",
  description:
    "Delivers the events routed to one watch as a single turn to the watching agent (or one batch to a code watcher), holding them while the agent is busy, waiting on the user, or has another automatic turn (a compaction) pending.",
  // instant: indexed reads and writes on one transaction; the turn is typed
  // to an agent that is idle by construction (busy ⇒ held).
  hold: "instant",
  input: z.object({ watchId: watchIdKind.schema }),
  event: z.never(),
  dedup: { key: ({ watchId }) => watchId },
  run: async ({ input: { watchId } }) => {
    if (!isMain()) return;
    const out = await db.transaction(async (tx) => {
      const claim = await claimDelivery(tx, watchId, productionPorts);
      if (claim.kind === "rerouted") {
        for (const to of claim.to)
          await watchDeliverJob.enqueue({ watchId: to }, enqueueOn(tx));
      }
      return claim;
    });
    // After the commit, on no transaction: see claimDelivery.
    if (out.kind !== "claimed") return;
    const sent = await sendClaimedTurn(db, out, productionPorts);
    // The rows moved while it was sent (a quiet withdrawn, another delivery
    // first): deliver what is left now — an empty run if nothing is.
    // Or the watcher stopped after the claim read it: deliver again, deciding
    // from the new status (a dead watch re-routes, a `gone` one holds). Each
    // re-run reads a state the last one could not, so it cannot repeat.
    if (sent.kind !== "delivered") await watchDeliverJob.enqueue({ watchId });
  },
});

export const watchQuietJob = defineJob({
  name: "watch.quiet",
  description:
    "Re-checks whether a watched task subtree went quiet (no agent busy, nothing armed that can launch) and tells its watcher once when it does.",
  hold: "instant",
  input: z.object({ watchId: watchIdKind.schema }),
  event: z.never(),
  dedup: { key: ({ watchId }) => watchId },
  run: async ({ input: { watchId } }) => {
    if (!isMain()) return;
    await db.transaction(async (tx) => {
      if (
        (await evaluateQuiet(tx, watchId, automaticTurnComing)) ===
        "became-quiet"
      )
        await watchDeliverJob.enqueue({ watchId }, enqueueOn(tx));
    });
  },
});

/** Re-evaluate quiet for every live watch on `taskId`'s chain. */
async function enqueueQuietForChain(
  exec: DbExecutor,
  taskId: string,
): Promise<void> {
  for (const w of await liveWatchesOnChain(exec, taskId))
    await watchQuietJob.enqueue({ watchId: w.id }, enqueueOn(exec));
}

export const watchIngestJob = defineJob({
  name: "watch.ingest",
  description:
    "Turns a fact in a task subtree (an agent started, a report, a flag, a task settled) into events for the nearest agent or automation watching that subtree.",
  hold: "instant",
  input: z.object({ source: z.string() }),
  // Any source's payload: the source's own `toEvents` reads it.
  event: z.object({}).passthrough(),
  dedup: "none",
  run: async ({ input, event }) => {
    if (!event) return;
    if (!isMain()) return;
    const source = watchSourceById(input.source);
    if (source === undefined)
      throw new Error(`watch.ingest: no WatchSource "${input.source}"`);
    const events = await source.toEvents(event);
    if (events.length === 0) return;
    await db.transaction(async (tx) => {
      for (const watchId of await routeEvents(tx, events))
        await watchDeliverJob.enqueue({ watchId }, enqueueOn(tx));
      // The chain each event was routed up — its own task's, unless it names
      // another.
      for (const taskId of new Set(
        events.map((e) => e.routeTaskId ?? e.taskId),
      ))
        await enqueueQuietForChain(tx, taskId);
    });
  },
});

export const watchOnTaskStatusJob = defineJob({
  name: "watch.on-task-status",
  description:
    "When a task's status changes, re-checks whether the watched subtrees above it went quiet.",
  hold: "instant",
  input: z.object({}),
  dedup: "none",
  event: z
    .object({ taskId: z.string(), status: TaskStatusSchema })
    .passthrough(),
  when: () => isMain(),
  run: async ({ event }) => {
    if (!event) return;
    await enqueueQuietForChain(db, event.taskId);
  },
});

export const watchOnConversationStatusJob = defineJob({
  name: "watch.on-conversation-status",
  description:
    "When an agent starts or stops being busy, or stops waiting on the user, re-checks the watched subtrees above its task and delivers the events its own watches held meanwhile.",
  hold: "instant",
  input: z.object({}),
  dedup: "none",
  event: z
    .object({
      conversationId: z.string(),
      taskId: z.string().nullable(),
      status: ConversationStatusSchema,
      previousStatus: ConversationStatusSchema,
    })
    .passthrough(),
  run: async ({ event }) => {
    if (!event) return;
    // The watcher ending (or coming back) moves who manages the tasks it
    // watches. Not main-only: it rewrites a derived row from this DB's own
    // watches and delivers nothing, like the tree-watch take-over.
    if (isActiveStatus(event.status) !== isActiveStatus(event.previousStatus))
      await refreshTaskManagers(
        db,
        (await watchesOf(event.conversationId)).map((w) => w.taskId),
      );
    if (!isMain()) return;
    // Leaving or entering busy moves quiet; so can any change of an agent at
    // rest (a turn about to reach it — automaticTurnComing —
    // starts, is dropped with its agent going `gone`, or is marked stuck by
    // `waitingFor`, all with busy unchanged). A re-check that finds nothing
    // moved raises nothing.
    const busyChanged =
      isAgentBusy(event.status) !== isAgentBusy(event.previousStatus);
    if ((busyChanged || !isAgentBusy(event.status)) && event.taskId !== null)
      await enqueueQuietForChain(db, event.taskId);
    // Its own open watches holding undelivered events: deliver now (or
    // re-route, when it just ended). Every change that can end a hold lands
    // here: leaving a busy status, `waitingFor` clearing (the event fires on
    // it too, the status unchanged), and the end of another plugin's pending
    // turn (that turn makes the agent busy, then idle again). Still unable to
    // take a turn ⇒ delivery holds anyway.
    if (isAgentBusy(event.status)) return;
    const holding = await db
      .select({ id: _taskWatches.id })
      .from(_taskWatches)
      .where(
        and(
          eq(_taskWatches.watcherConversationId, event.conversationId),
          isNull(_taskWatches.endedAt),
          exists(
            db
              .select({ id: _watchInbox.id })
              .from(_watchInbox)
              .where(
                and(
                  eq(_watchInbox.watchId, _taskWatches.id),
                  isNull(_watchInbox.deliveredInTurn),
                ),
              ),
          ),
        ),
      );
    for (const w of holding) await watchDeliverJob.enqueue({ watchId: w.id });
  },
});

export const watchOnTaskFiledJob = defineJob({
  name: "watch.on-task-filed",
  description:
    "When a task is created or re-filed, re-derives which agent manages it and everything under it — a task is managed by the nearest live agent watch up its folder chain.",
  hold: "instant",
  input: z.object({}),
  dedup: "none",
  // `tasks.created` and `tasks.refiled` both carry the task's id.
  event: z.object({ taskId: z.string() }).passthrough(),
  // Not main-only: it rewrites a derived row from this DB's own watches and
  // delivers nothing, like the status job's refresh.
  run: async ({ event }) => {
    if (!event) return;
    await refreshTaskManagers(db, [event.taskId]);
  },
});

export const watchOnConversationCreatedJob = defineJob({
  name: "watch.on-conversation-created",
  description:
    "When an agent is launched, re-checks the watched subtrees above its task (a new conversation is busy from its first row); when it starts on the root task of a mandate granting watch.tree, makes it the one watching the whole tree (taking the watch over from an earlier conversation there).",
  hold: "instant",
  input: z.object({}),
  dedup: "none",
  event: z
    .object({ conversationId: z.string(), taskId: z.string() })
    .passthrough(),
  // The take-over is not main-only: it writes the watch row and delivers
  // nothing, and `takeOverTreeWatch` is idempotent, so a forked DB replaying
  // it is harmless.
  run: async ({ event }) => {
    if (!event) return;
    // An insert reports previousStatus = status (`conversationStatusChange`),
    // so the status job never sees a new `starting` row cross into busy: the
    // launch is re-checked here. Main-only, like every quiet re-check.
    if (isMain()) await enqueueQuietForChain(db, event.taskId);
    await takeOverIfTreeRoot(event.taskId, event.conversationId);
  },
});

/**
 * The one rule for who watches a whole tree: a conversation on the root task
 * of a mandate granting watch.tree takes the tree watch over. Read both when
 * an agent starts (`watch.on-conversation-created`) and when a running task's
 * mandate changes under its agent (`watch.on-mandate-changed`).
 */
async function takeOverIfTreeRoot(
  taskId: string,
  conversationId: string,
): Promise<void> {
  const mandate = await mandateOf(taskId);
  if (mandate.kind !== "found" || mandate.rootTaskId !== taskId) return;
  if ((await grantOf(watchTree, conversationId)) === null) return;
  await takeOverTreeWatch(taskId, conversationId);
}

export const watchOnMandateChangedJob = defineJob({
  name: "watch.on-mandate-changed",
  description:
    "When tasks' effective mandate changes under their running agents (become_supervisor, the task detail's Mandate select), makes each live agent now on the root task of a mandate granting watch.tree the one watching the whole tree — so the tasks it filed before the switch are managed by it and their events reach it.",
  hold: "instant",
  input: z.object({}),
  dedup: "none",
  event: z.object({ taskIds: z.array(z.string()) }).passthrough(),
  // Not main-only, like the take-over on launch: it writes the watch row and
  // delivers nothing, and the take-over is idempotent.
  run: async ({ event }) => {
    if (!event) return;
    const moved = new Set(event.taskIds);
    // A side chat states its own mandate, which grants no watch.tree: only the
    // conversation running the task passes `grantOf`.
    const live = (await listActiveConversations()).filter((c) =>
      moved.has(c.taskId),
    );
    for (const c of live) await takeOverIfTreeRoot(c.taskId, c.id);
  },
});

export const watchManagersReconcileJob = defineJob({
  name: "watch.managers-reconcile",
  description:
    "Re-derives which agent manages each task from the live watches — the backstop for a watch removed without a refresh (its conversation or attempt deleted, the watch going with it by cascade).",
  hold: "instant",
  input: z.object({}),
  event: z.never(),
  dedup: "singleton",
  // A schedule, not a signal: a cascade delete runs no app code, so nothing
  // tells the watch plugin a watch disappeared. Every other change refreshes
  // inline (the watch writes, the watcher's conversation ending).
  schedule: { cron: "15 4 * * *" },
  run: () => reconcileTaskManagers(),
});

/** Re-derive the manager of every task that has a row or sits under an open
 * watch (each refresh covers its ids' subtrees). */
async function reconcileTaskManagers(): Promise<void> {
  const managed = await db
    .select({ taskId: tasksManager.table.taskId })
    .from(tasksManager.table);
  const watched = await db
    .select({ taskId: _taskWatches.taskId })
    .from(_taskWatches)
    .where(isNull(_taskWatches.endedAt));
  await refreshTaskManagers(db, [
    ...managed.map((r) => r.taskId),
    ...watched.map((r) => r.taskId),
  ]);
}

// At startup too: a database whose watches predate the table (or missed a
// refresh while the backend was down) is right from boot, not from 04:15.
export const watchManagersReconcileWarmup = defineWarmup({
  name: "watch.managers-reconcile",
  description:
    "Re-derives which agent manages each task from the live watches at startup.",
  scope: "worktree",
  run: () => reconcileTaskManagers(),
});
