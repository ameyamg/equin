/**
 * The watch policy against the REAL worktree DB, inside rolled-back
 * transactions (`worktreeDbScenario`): routing to the nearest live watch,
 * re-routing off a dead one, quiet transitions, and delivery batching N rows
 * into ONE turn — held while the watcher is busy or waiting on the user,
 * idempotent across a retry. The agent side (submit, digest) is a fake port.
 *
 * Needs this worktree's DB as `./equin build` leaves it (the task_watches /
 * watch_inbox migration applied, the derived views built).
 *
 * Run: `./equin test plugins/tasks/plugins/orchestration/plugins/watch`.
 */
import { describe, expect, test } from "bun:test";
import { sql, eq } from "drizzle-orm";
import {
  worktreeDbScenario,
  type DbExecutor,
} from "@plugins/database/plugins/db-test-fixture/plugins/worktree-db/server/testing";
import { FALLBACK_MODEL } from "@plugins/conversations/plugins/model-provider/core";
import type { TurnId } from "@plugins/conversations/plugins/turn-ledger/core";
import type { TurnReadiness } from "@plugins/conversations/plugins/automatic-turn/server";
import { watchEventIdKind, type WatchEvent, type WatchId } from "../../core";
import {
  claimDelivery,
  sendClaimedTurn,
  turnIdFor,
  type DeliverOutcome,
  type DeliverPorts,
} from "./deliver";
import {
  endWatch,
  nearestLiveWatch,
  refreshTaskManagers,
  takeOverTreeWatch,
  watchTask,
} from "./queries";
import { evaluateQuiet } from "./quiet";
import { routeEvents } from "./route";
import { _taskWatches, _watchInbox, tasksManager } from "./tables";

type Tx = DbExecutor;

/** The idle agents a turn is about to reach (automatic-turn's
 * `automaticTurnComing`, tested there): set by the test. */
const coming = new Set<string>();
const turnComing = async (conversationId: string) => coming.has(conversationId);

let seq = 0;
const uid = (k: string) => `wt${k}-${Date.now()}-${++seq}`;

async function task(tx: Tx, folderId: string | null): Promise<string> {
  const id = uid("task");
  await tx.execute(sql`
    INSERT INTO tasks (id, cluster_id, title, title_auto, rank, folder_id, created_at, updated_at, mandate_ref, author_kind)
    VALUES (${id}, ${id}, ${`T ${id}`}, true, ${id}, ${folderId}, now(), now(),
            ${folderId === null ? sql`'interactive'` : sql`NULL`}, 'human')
  `);
  return id;
}

/** A conversation on `taskId` (its own attempt) in `status`. */
async function conversation(
  tx: Tx,
  taskId: string,
  status: "starting" | "working" | "waiting" | "done",
): Promise<string> {
  const attemptId = uid("att");
  const id = uid("conv");
  await tx.execute(sql`
    INSERT INTO attempts (id, task_id, worktree_path)
    VALUES (${attemptId}, ${taskId}, ${`/tmp/${attemptId}`})
  `);
  await tx.execute(sql`
    INSERT INTO conversations (id, attempt_id, status, runtime, model, launch_cause)
    VALUES (${id}, ${attemptId}, ${status}, 'sdk', ${FALLBACK_MODEL}, 'direct')
  `);
  return id;
}

async function setStatus(tx: Tx, conversationId: string, status: string) {
  await tx.execute(
    sql`UPDATE conversations SET status = ${status} WHERE id = ${conversationId}`,
  );
}

async function arm(tx: Tx, taskId: string) {
  await tx.execute(sql`
    INSERT INTO tasks_ext_auto_start (parent_id, auto_start_at, auto_start_model, armed_from)
    VALUES (${taskId}, now(), ${FALLBACK_MODEL}, 'tasks')
  `);
}

async function inbox(tx: Tx, watchId: WatchId) {
  return tx.select().from(_watchInbox).where(eq(_watchInbox.watchId, watchId));
}

/** A fake agent: records every submitted turn (its ledger — a turn id it
 * holds is a duplicate); its readiness per conversation (ready unless set).
 * `onRecorded` runs on the scenario's transaction: `deliver` binds it. */
function fakePorts(state: Map<string, TurnReadiness> = new Map()) {
  const turns: { conversationId: string; turnId: TurnId; text: string }[] = [];
  const batches: WatchEvent[][] = [];
  const ports: DeliverPorts = {
    readiness: async (id) => state.get(id) ?? { kind: "ready" },
    turnComing,
    submit: async (conversationId, turnId, text, onRecorded) => {
      if (turns.some((t) => t.turnId === turnId)) return { kind: "duplicate" };
      // The hook first, as on the ledger's transaction: a throw records nothing.
      await onRecorded(NO_TX);
      turns.push({ conversationId, turnId, text });
      return { kind: "recorded" };
    },
    digest: async () => "DIGEST",
    handler: (id) =>
      id === "test.handler"
        ? {
            id,
            onEvents: async (batch) => {
              batches.push(batch);
            },
          }
        : undefined,
  };
  return { ports, turns, batches, state };
}

/** Stands for the ledger's transaction until {@link onTx} binds the scenario's. */
const NO_TX = null as unknown as DbExecutor;

/** `ports` whose recording hook runs in a savepoint of `tx` — standing in for
 * the ledger's transaction: a throw rolls back what the hook wrote. */
function onTx(tx: Tx, ports: DeliverPorts): DeliverPorts {
  return {
    ...ports,
    submit: (conversationId, turnId, text, onRecorded) =>
      ports.submit(conversationId, turnId, text, () =>
        tx.transaction((sp) => onRecorded(sp)),
      ),
  };
}

/** The job's two steps on the scenario's one transaction: read the batch,
 * then send a conversation turn. */
async function deliver(
  tx: Tx,
  watchId: WatchId,
  ports: DeliverPorts,
): Promise<DeliverOutcome | { kind: "changed" } | { kind: "stopped" }> {
  const out = await claimDelivery(tx, watchId, ports);
  return out.kind === "claimed"
    ? sendClaimedTurn(tx, out, onTx(tx, ports))
    : out;
}

describe("routing", () => {
  test("goes to the nearest live watch, skipping the actor's own, an ended one and a done watcher", async () => {
    const got = await worktreeDbScenario(async (tx) => {
      const root = await task(tx, null);
      const mid = await task(tx, root);
      const leaf = await task(tx, mid);
      const rootConv = await conversation(tx, root, "waiting");
      const midConv = await conversation(tx, mid, "waiting");
      const leafConv = await conversation(tx, leaf, "working");
      const rootW = await watchTask(
        root,
        { kind: "conversation", conversationId: rootConv },
        tx,
      );
      const midW = await watchTask(
        mid,
        { kind: "conversation", conversationId: midConv },
        tx,
      );

      const nearest = (
        await nearestLiveWatch(tx, leaf, {
          actorConversationId: null,
          aboutTaskId: leaf,
        })
      )?.id;
      // The actor's own watch never hears its action.
      const notOwn = (
        await nearestLiveWatch(tx, leaf, {
          actorConversationId: midConv,
          aboutTaskId: leaf,
        })
      )?.id;
      await setStatus(tx, midConv, "done");
      const afterDone = (
        await nearestLiveWatch(tx, leaf, {
          actorConversationId: null,
          aboutTaskId: leaf,
        })
      )?.id;
      await endWatch(rootW.id, tx);
      const afterEnd = await nearestLiveWatch(tx, leaf, {
        actorConversationId: null,
        aboutTaskId: leaf,
      });

      // Routing writes one inbox row per event, to the nearest live watch.
      await setStatus(tx, midConv, "waiting");
      const routed = await routeEvents(tx, [
        {
          kind: "reported",
          taskId: leaf,
          actorConversationId: leafConv,
          summary: "a",
        },
        { kind: "flagged", taskId: leaf, summary: "b" },
      ]);
      return {
        rootW: rootW.id,
        midW: midW.id,
        nearest,
        notOwn,
        afterDone,
        afterEnd,
        routed: [...routed],
        midInbox: (await inbox(tx, midW.id)).map((r) => r.kind).sort(),
      };
    });
    expect(got.nearest).toBe(got.midW);
    expect(got.notOwn).toBe(got.rootW);
    expect(got.afterDone).toBe(got.rootW);
    expect(got.afterEnd).toBeNull();
    expect(got.routed).toEqual([got.midW]);
    expect(got.midInbox).toEqual(["flagged", "reported"]);
  });

  test("an event about a task never reaches its own agent's watch: it goes to the task's manager", async () => {
    const got = await worktreeDbScenario(async (tx) => {
      const root = await task(tx, null);
      const mid = await task(tx, root);
      const rootConv = await conversation(tx, root, "waiting");
      const midConv = await conversation(tx, mid, "waiting");
      const rootW = await watchTask(
        root,
        { kind: "conversation", conversationId: rootConv },
        tx,
      );
      const midW = await watchTask(
        mid,
        { kind: "conversation", conversationId: midConv },
        tx,
      );
      // The sub-supervisor's own task settles while its agent rests (a
      // delivered attempt): its manager hears it, not the agent itself —
      // told, the agent took a turn that moved the task back, a loop
      // (conv-1796866859-wx47uy, 2026-12-10).
      const routed = await routeEvents(tx, [
        { kind: "settled", taskId: mid, summary: "mid settled" },
        { kind: "settled", taskId: root, summary: "root settled" },
      ]);
      return {
        rootW: rootW.id,
        routed: [...routed],
        rootInbox: (await inbox(tx, rootW.id)).map((r) => r.summary),
        midInbox: (await inbox(tx, midW.id)).map((r) => r.summary),
      };
    });
    // The root's own settle has no watch above it: dropped.
    expect(got.routed).toEqual([got.rootW]);
    expect(got.rootInbox).toEqual(["mid settled"]);
    expect(got.midInbox).toEqual([]);
  });

  test("an event naming routeTaskId goes up that task's chain, still about its own task", async () => {
    const got = await worktreeDbScenario(async (tx) => {
      const tree = await task(tx, null);
      const loose = await task(tx, null);
      const treeConv = await conversation(tx, tree, "waiting");
      const treeW = await watchTask(
        tree,
        { kind: "conversation", conversationId: treeConv },
        tx,
      );
      const routed = await routeEvents(tx, [
        { kind: "queued", taskId: loose, routeTaskId: tree, summary: "q" },
        // Its actor is the watcher: never hears its own action.
        {
          kind: "queued",
          taskId: loose,
          routeTaskId: tree,
          actorConversationId: treeConv,
          summary: "own",
        },
      ]);
      return {
        treeW: treeW.id,
        loose,
        routed: [...routed],
        inbox: (await inbox(tx, treeW.id)).map((r) => [r.taskId, r.summary]),
      };
    });
    expect(got.routed).toEqual([got.treeW]);
    expect(got.inbox).toEqual([[got.loose, "q"]]);
  });

  test("watchTask is idempotent per (task, watcher)", async () => {
    const got = await worktreeDbScenario(async (tx) => {
      const root = await task(tx, null);
      const a = await watchTask(
        root,
        { kind: "code", handler: "h", key: "k" },
        tx,
      );
      const b = await watchTask(
        root,
        { kind: "code", handler: "h", key: "k" },
        tx,
      );
      const c = await watchTask(
        root,
        { kind: "code", handler: "h", key: "other" },
        tx,
      );
      return { a: a.id, b: b.id, c: c.id };
    });
    expect(got.b).toBe(got.a);
    expect(got.c).not.toBe(got.a);
  });
});

describe("quiet", () => {
  test("one event per false → true flip; the watcher's own conversation and armed-but-blocked tasks do not count", async () => {
    const got = await worktreeDbScenario(async (tx) => {
      const root = await task(tx, null);
      const child = await task(tx, root);
      const blocker = await task(tx, null);
      const watcherConv = await conversation(tx, root, "working");
      const worker = await conversation(tx, child, "working");
      const w = await watchTask(
        root,
        { kind: "conversation", conversationId: watcherConv },
        tx,
      );
      const initiallyQuiet = w.quiet;

      await setStatus(tx, worker, "waiting");
      const first = await evaluateQuiet(tx, w.id, turnComing);
      const again = await evaluateQuiet(tx, w.id, turnComing);

      // An armed task blocked by an unresolved prerequisite launches nothing.
      const armedBlocked = await task(tx, root);
      await arm(tx, armedBlocked);
      await tx.execute(sql`
        INSERT INTO task_dependencies (task_id, depends_on_task_id, created_at)
        VALUES (${armedBlocked}, ${blocker}, now())`);
      const withBlocked = await evaluateQuiet(tx, w.id, turnComing);

      // An armed task that can launch keeps the subtree active.
      const armed = await task(tx, root);
      await arm(tx, armed);
      const withArmed = await evaluateQuiet(tx, w.id, turnComing);
      await tx.execute(
        sql`DELETE FROM tasks_ext_auto_start WHERE parent_id = ${armed}`,
      );
      const quietAgain = await evaluateQuiet(tx, w.id, turnComing);

      return {
        initiallyQuiet,
        first,
        again,
        withBlocked,
        withArmed,
        quietAgain,
        quietEvents: (await inbox(tx, w.id)).filter((r) => r.kind === "quiet")
          .length,
      };
    });
    expect(got.initiallyQuiet).toBe(false);
    expect(got.first).toBe("became-quiet");
    expect(got.again).toBe("unchanged");
    expect(got.withBlocked).toBe("unchanged");
    expect(got.withArmed).toBe("became-busy");
    expect(got.quietAgain).toBe("became-quiet");
    // The first quiet, never delivered, was withdrawn by the busy flip.
    expect(got.quietEvents).toBe(1);
  });
});

describe("quiet while a turn is about to reach an idle agent", () => {
  test("an idle agent a turn is about to reach keeps the subtree busy though it reads waiting; quiet once nothing is coming", async () => {
    const got = await worktreeDbScenario(async (tx) => {
      const root = await task(tx, null);
      const child = await task(tx, root);
      const watcherConv = await conversation(tx, root, "working");
      const worker = await conversation(tx, child, "working");
      const w = await watchTask(
        root,
        { kind: "conversation", conversationId: watcherConv },
        tx,
      );
      // The agent queued a compaction and ended its turn: the `/compact` is
      // on its way, the status not reconciled back yet.
      coming.add(worker);
      await setStatus(tx, worker, "waiting");
      const queued = await evaluateQuiet(tx, w.id, turnComing);
      // It started (busy) and ended: at rest, nothing coming.
      coming.delete(worker);
      const settled = await evaluateQuiet(tx, w.id, turnComing);
      return { queued, settled };
    });
    expect(got.queued).toBe("unchanged");
    expect(got.settled).toBe("became-quiet");
  });
});

describe("quiet while an agent is starting", () => {
  test("a quiet held for a busy watcher is withdrawn at delivery when an agent launched meanwhile; the agent settling raises a fresh one", async () => {
    const fake = fakePorts();
    const got = await worktreeDbScenario(async (tx) => {
      const root = await task(tx, null);
      const done = await task(tx, root);
      const watcherConv = await conversation(tx, root, "working");
      const last = await conversation(tx, done, "working");
      const w = await watchTask(
        root,
        { kind: "conversation", conversationId: watcherConv },
        tx,
      );
      const before = w.quiet;
      // The last child settled while the watcher was in a turn: correct then.
      await setStatus(tx, last, "done");
      fake.state.set(watcherConv, { kind: "held", reason: "busy" });
      const recorded = await evaluateQuiet(tx, w.id, turnComing);
      const held = await deliver(tx, w.id, fake.ports);
      // Still in that turn, the watcher files a child that launches at once.
      // No re-check runs (as when no trigger reached evaluateQuiet).
      const next = await task(tx, root);
      const starting = await conversation(tx, next, "starting");
      fake.state.delete(watcherConv);
      const atDelivery = await deliver(tx, w.id, fake.ports);
      const quietRowsLeft = (await inbox(tx, w.id)).length;
      const [row] = await tx
        .select({ quiet: _taskWatches.quiet })
        .from(_taskWatches)
        .where(eq(_taskWatches.id, w.id));
      // The new agent settles: quiet is true again, and said once.
      await setStatus(tx, starting, "waiting");
      const settled = await evaluateQuiet(tx, w.id, turnComing);
      const afterSettle = await deliver(tx, w.id, fake.ports);
      return {
        before,
        recorded,
        held: held.kind,
        atDelivery,
        quietRowsLeft,
        quietColumn: row?.quiet,
        settled,
        afterSettle,
      };
    });
    expect(got.before).toBe(false);
    expect(got.recorded).toBe("became-quiet");
    expect(got.held).toBe("held");
    expect(got.atDelivery).toEqual({ kind: "empty" });
    expect(got.quietRowsLeft).toBe(0);
    expect(got.quietColumn).toBe(false);
    expect(got.settled).toBe("became-quiet");
    expect(got.afterSettle.kind).toBe("delivered");
    expect(fake.turns).toHaveLength(1);
    expect(fake.turns[0]?.text).toContain("- quiet · ");
  });

  test("a starting agent keeps the subtree busy, and the flip withdraws only the undelivered quiet — other events still go", async () => {
    const fake = fakePorts();
    const got = await worktreeDbScenario(async (tx) => {
      const root = await task(tx, null);
      const child = await task(tx, root);
      const watcherConv = await conversation(tx, root, "working");
      const worker = await conversation(tx, child, "working");
      const w = await watchTask(
        root,
        { kind: "conversation", conversationId: watcherConv },
        tx,
      );
      await setStatus(tx, worker, "waiting");
      const quiet = await evaluateQuiet(tx, w.id, turnComing);
      await routeEvents(tx, [
        { kind: "flagged", taskId: child, summary: "caveat" },
      ]);
      await conversation(tx, child, "starting");
      const busy = await evaluateQuiet(tx, w.id, turnComing);
      const kinds = (await inbox(tx, w.id)).map((r) => r.kind);
      const out = await deliver(tx, w.id, fake.ports);
      return { quiet, busy, kinds, out: out.kind };
    });
    expect(got.quiet).toBe("became-quiet");
    expect(got.busy).toBe("became-busy");
    expect(got.kinds).toEqual(["flagged"]);
    expect(got.out).toBe("delivered");
    expect(fake.turns).toHaveLength(1);
    expect(fake.turns[0]?.text).not.toContain("- quiet · ");
  });
});

describe("a quiet event waiting while the flag already reads busy", () => {
  test("is withdrawn at delivery: the re-check does not depend on seeing the flip", async () => {
    // 2026-11-22: replayed `quiet` rows reached three supervisors whose
    // subtrees had agents working — the flag was already false, so the
    // delivery re-check (which withdrew only on a flip) let them through.
    const fake = fakePorts();
    const got = await worktreeDbScenario(async (tx) => {
      const root = await task(tx, null);
      const child = await task(tx, root);
      const watcherConv = await conversation(tx, root, "waiting");
      await conversation(tx, child, "working");
      const w = await watchTask(
        root,
        { kind: "conversation", conversationId: watcherConv },
        tx,
      );
      // A quiet row waits (re-routed from a watch below, or recorded before
      // a flip no check saw) while the flag says busy.
      await tx.insert(_watchInbox).values({
        id: watchEventIdKind.mint(),
        watchId: w.id,
        kind: "quiet",
        taskId: root,
        summary: "Nothing runs in this subtree any more",
      });
      await routeEvents(tx, [{ kind: "flagged", taskId: child, summary: "x" }]);
      const flag = w.quiet;
      const out = await deliver(tx, w.id, fake.ports);
      const kinds = (await inbox(tx, w.id)).map((r) => r.kind);
      return { flag, out, kinds };
    });
    expect(got.flag).toBe(false);
    expect(got.out).toMatchObject({ kind: "delivered", count: 1 });
    expect(got.kinds).toEqual(["flagged"]);
    expect(fake.turns[0]?.text).not.toContain("- quiet · ");
  });
});

describe("delivery", () => {
  test("N rows become ONE turn; a retry is the same turn; nothing left after", async () => {
    const fake = fakePorts();
    const got = await worktreeDbScenario(async (tx) => {
      const root = await task(tx, null);
      const child = await task(tx, root);
      const conv = await conversation(tx, root, "waiting");
      const w = await watchTask(
        root,
        { kind: "conversation", conversationId: conv },
        tx,
      );
      await routeEvents(tx, [
        { kind: "reported", taskId: child, summary: "line one\nline two" },
        { kind: "flagged", taskId: child, summary: "caveat" },
        { kind: "settled", taskId: child, summary: "done" },
      ]);
      const ids = (await inbox(tx, w.id)).map((r) => r.id);
      const out = await deliver(tx, w.id, fake.ports);
      const second = await deliver(tx, w.id, fake.ports);
      return { ids, out, second, conv };
    });
    expect(got.out).toEqual({
      kind: "delivered",
      turnId: turnIdFor(got.ids),
      count: 3,
    });
    expect(got.second).toEqual({ kind: "empty" });
    expect(fake.turns).toHaveLength(1);
    const [turn] = fake.turns;
    expect(turn?.conversationId).toBe(got.conv);
    expect(turn?.text).toContain("3 events in the tasks you watch:");
    expect(turn?.text).toContain("    line two");
    expect(turn?.text.endsWith("\n\nDIGEST")).toBe(true);
    // The id is a digest of the row SET, whatever their order.
    expect(turnIdFor([...got.ids].reverse())).toBe(turnIdFor(got.ids));
  });

  test("a conversation turn is only claimed on the transaction; sending is the second step", async () => {
    const fake = fakePorts();
    const got = await worktreeDbScenario(async (tx) => {
      const root = await task(tx, null);
      const watched = await task(tx, root);
      const conv = await conversation(tx, root, "waiting");
      const w = await watchTask(
        root,
        { kind: "conversation", conversationId: conv },
        tx,
      );
      await routeEvents(tx, [
        { kind: "flagged", taskId: watched, summary: "x" },
      ]);
      const claim = await claimDelivery(tx, w.id, fake.ports);
      return { claim: claim.kind, sentOnClaim: fake.turns.length };
    });
    expect(got.claim).toBe("claimed");
    expect(got.sentOnClaim).toBe(0);
  });

  test("a send that records no turn leaves the rows undelivered; nothing is written before the turn is recorded", async () => {
    const fake = fakePorts();
    const got = await worktreeDbScenario(async (tx) => {
      const root = await task(tx, null);
      const watched = await task(tx, root);
      const conv = await conversation(tx, root, "waiting");
      const w = await watchTask(
        root,
        { kind: "conversation", conversationId: conv },
        tx,
      );
      await routeEvents(tx, [
        { kind: "flagged", taskId: watched, summary: "x" },
      ]);
      const failing: DeliverPorts = {
        ...fake.ports,
        submit: async () => {
          throw new Error("agent gone");
        },
      };
      let error: string | null = null;
      try {
        await deliver(tx, w.id, failing);
      } catch (err) {
        error = (err as Error).message;
      }
      const undeliveredCount = async () =>
        (await inbox(tx, w.id)).filter((r) => r.deliveredInTurn === null)
          .length;
      const afterFailure = await undeliveredCount();
      // The backend dies between the read and the send.
      await claimDelivery(tx, w.id, fake.ports);
      const afterRead = await undeliveredCount();
      const recovered = await deliver(tx, w.id, fake.ports);
      const again = await deliver(tx, w.id, fake.ports);
      return { error, afterFailure, afterRead, recovered, again };
    });
    expect(got.error).toBe("agent gone");
    expect(got.afterFailure).toBe(1);
    expect(got.afterRead).toBe(1);
    expect(got.recovered.kind).toBe("delivered");
    expect(got.again).toEqual({ kind: "empty" });
    expect(fake.turns).toHaveLength(1);
  });

  test("a delivered event is never delivered again, even once its turn is gone from the ledger", async () => {
    // 2026-11-21/22: the ledger sweeps settled turns after 7 days; delivery
    // read a claimed row whose turn was missing as "never sent" and sent
    // week-old events again, beside the new one (5 watchers, up to 41 rows).
    const fake = fakePorts();
    const got = await worktreeDbScenario(async (tx) => {
      const root = await task(tx, null);
      const child = await task(tx, root);
      const conv = await conversation(tx, root, "waiting");
      const w = await watchTask(
        root,
        { kind: "conversation", conversationId: conv },
        tx,
      );
      await routeEvents(tx, [
        { kind: "backlog", taskId: child, summary: "old" },
      ]);
      const first = await deliver(tx, w.id, fake.ports);
      // Retention sweeps the turn.
      fake.turns.length = 0;
      await routeEvents(tx, [
        { kind: "settled", taskId: child, summary: "new" },
      ]);
      const second = await deliver(tx, w.id, fake.ports);
      return { first, second };
    });
    expect(got.first.kind).toBe("delivered");
    expect(got.second).toMatchObject({ kind: "delivered", count: 1 });
    expect(fake.turns).toHaveLength(1);
    expect(fake.turns[0]?.text).toContain("— new");
    expect(fake.turns[0]?.text).not.toContain("— old");
  });

  test("rows changed while the turn was being sent: nothing is recorded, and the next run sends what is left once", async () => {
    const fake = fakePorts();
    const got = await worktreeDbScenario(async (tx) => {
      const root = await task(tx, null);
      const watched = await task(tx, root);
      const conv = await conversation(tx, root, "waiting");
      const w = await watchTask(
        root,
        { kind: "conversation", conversationId: conv },
        tx,
      );
      await routeEvents(tx, [
        { kind: "flagged", taskId: watched, summary: "a" },
        { kind: "reported", taskId: watched, summary: "b" },
      ]);
      const claim = await claimDelivery(tx, w.id, fake.ports);
      if (claim.kind !== "claimed") throw new Error(claim.kind);
      // A second delivery records one of the rows first.
      const [first] = await inbox(tx, w.id);
      await tx
        .update(_watchInbox)
        .set({ deliveredInTurn: "turn-other" })
        .where(eq(_watchInbox.id, first!.id));
      const raced = await sendClaimedTurn(tx, claim, onTx(tx, fake.ports));
      const recordedOnRace = fake.turns.length;
      const rest = await deliver(tx, w.id, fake.ports);
      // Two runs gathered the same rows: the second finds the turn recorded.
      await routeEvents(tx, [
        { kind: "settled", taskId: watched, summary: "c" },
      ]);
      const a = await claimDelivery(tx, w.id, fake.ports);
      const b = await claimDelivery(tx, w.id, fake.ports);
      if (a.kind !== "claimed" || b.kind !== "claimed")
        throw new Error("not claimed");
      const firstSend = await sendClaimedTurn(tx, a, onTx(tx, fake.ports));
      const secondSend = await sendClaimedTurn(tx, b, onTx(tx, fake.ports));
      return { raced, recordedOnRace, rest, firstSend, secondSend };
    });
    expect(got.firstSend.kind).toBe("delivered");
    expect(got.secondSend).toEqual({ kind: "changed" });
    expect(got.raced).toEqual({ kind: "changed" });
    expect(got.recordedOnRace).toBe(0);
    expect(got.rest).toMatchObject({ kind: "delivered", count: 1 });
    expect(fake.turns).toHaveLength(2);
  });

  test("held while the watcher cannot take an automatic turn, claiming nothing", async () => {
    const fake = fakePorts();
    const got = await worktreeDbScenario(async (tx) => {
      const root = await task(tx, null);
      const watched = await task(tx, root);
      const conv = await conversation(tx, root, "working");
      const w = await watchTask(
        root,
        { kind: "conversation", conversationId: conv },
        tx,
      );
      await routeEvents(tx, [
        { kind: "flagged", taskId: watched, summary: "x" },
      ]);
      fake.state.set(conv, { kind: "held", reason: "busy" });
      const busy = await deliver(tx, w.id, fake.ports);
      fake.state.set(conv, { kind: "held", reason: "waiting-for" });
      const asking = await deliver(tx, w.id, fake.ports);
      // Another plugin's turn (a compaction) goes first: typed after an
      // event turn it would reach a busy CLI.
      fake.state.set(conv, {
        kind: "held",
        reason: "pending-turn",
        by: "other",
      });
      const pending = await deliver(tx, w.id, fake.ports);
      const unclaimed = (await inbox(tx, w.id)).filter(
        (r) => r.deliveredInTurn === null,
      ).length;
      fake.state.set(conv, { kind: "ready" });
      const idle = await deliver(tx, w.id, fake.ports);
      return { busy, asking, pending, unclaimed, idle };
    });
    expect(got.busy).toEqual({ kind: "held", reason: "busy" });
    expect(got.asking).toEqual({ kind: "held", reason: "waiting-for" });
    expect(got.pending).toEqual({
      kind: "held",
      reason: "pending-turn",
      by: "other",
    });
    expect(got.unclaimed).toBe(1);
    expect(got.idle.kind).toBe("delivered");
    expect(fake.turns).toHaveLength(1);
  });

  test("a dead watcher's rows move to the next live watch above", async () => {
    const fake = fakePorts();
    const got = await worktreeDbScenario(async (tx) => {
      const root = await task(tx, null);
      const mid = await task(tx, root);
      const leaf = await task(tx, mid);
      const rootConv = await conversation(tx, root, "waiting");
      const midConv = await conversation(tx, mid, "waiting");
      const rootW = await watchTask(
        root,
        { kind: "conversation", conversationId: rootConv },
        tx,
      );
      const midW = await watchTask(
        mid,
        { kind: "conversation", conversationId: midConv },
        tx,
      );
      await routeEvents(tx, [{ kind: "reported", taskId: leaf, summary: "r" }]);
      await setStatus(tx, midConv, "done");
      const out = await deliver(tx, midW.id, fake.ports);
      return {
        out,
        rootW: rootW.id,
        rootInbox: (await inbox(tx, rootW.id)).length,
        midInbox: (await inbox(tx, midW.id)).length,
      };
    });
    expect(got.out).toEqual({ kind: "rerouted", to: [got.rootW], dropped: 0 });
    expect(got.rootInbox).toBe(1);
    expect(got.midInbox).toBe(0);
    expect(fake.turns).toHaveLength(0);
  });

  // report-1795719040-48osuf: the claim read the watcher live, it closed
  // before the send, and the ledger's refusal was thrown — five retries of
  // the same failure. Now `stopped` is an outcome; the re-run decides.
  for (const status of ["done", "gone"] as const) {
    test(`a watcher that turns ${status} between the claim and the send: nothing recorded, and the re-run ${status === "done" ? "re-routes" : "holds"}`, async () => {
      const fake = fakePorts();
      const got = await worktreeDbScenario(async (tx) => {
        const root = await task(tx, null);
        const mid = await task(tx, root);
        const leaf = await task(tx, mid);
        const rootConv = await conversation(tx, root, "waiting");
        const midConv = await conversation(tx, mid, "waiting");
        const rootW = await watchTask(
          root,
          { kind: "conversation", conversationId: rootConv },
          tx,
        );
        const midW = await watchTask(
          mid,
          { kind: "conversation", conversationId: midConv },
          tx,
        );
        await routeEvents(tx, [
          { kind: "reported", taskId: leaf, summary: "r" },
        ]);
        const stopping: DeliverPorts = {
          ...fake.ports,
          // The ledger's answer once the conversation stopped: no hook run.
          submit: async (conversationId) => {
            await setStatus(tx, conversationId, status);
            fake.state.set(conversationId, {
              kind: "held",
              reason: "stopped",
              status,
            });
            return { kind: "stopped" };
          },
        };
        const sent = await deliver(tx, midW.id, stopping);
        const undeliveredAfterSend = (await inbox(tx, midW.id)).filter(
          (r) => r.deliveredInTurn === null,
        ).length;
        const rerun = await deliver(tx, midW.id, fake.ports);
        return {
          sent,
          undeliveredAfterSend,
          rerun,
          rootW: rootW.id,
          rootInbox: (await inbox(tx, rootW.id)).length,
          midInbox: (await inbox(tx, midW.id)).length,
        };
      });
      expect(got.sent).toEqual({ kind: "stopped" });
      expect(got.undeliveredAfterSend).toBe(1);
      if (status === "done") {
        expect(got.rerun).toEqual({
          kind: "rerouted",
          to: [got.rootW],
          dropped: 0,
        });
        expect(got.rootInbox).toBe(1);
        expect(got.midInbox).toBe(0);
      } else {
        expect(got.rerun).toEqual({
          kind: "held",
          reason: "stopped",
          status: "gone",
        });
        expect(got.rootInbox).toBe(0);
        expect(got.midInbox).toBe(1);
      }
      expect(fake.turns).toHaveLength(0);
    });
  }

  test("a code watcher gets the batch; an unknown handler throws", async () => {
    const fake = fakePorts();
    const got = await worktreeDbScenario(async (tx) => {
      const root = await task(tx, null);
      const w = await watchTask(
        root,
        { kind: "code", handler: "test.handler", key: "k" },
        tx,
      );
      await routeEvents(tx, [
        { kind: "reported", taskId: root, summary: "a" },
        { kind: "asking", taskId: root, summary: "b" },
      ]);
      const out = await deliver(tx, w.id, fake.ports);
      const orphan = await watchTask(
        root,
        { kind: "code", handler: "nobody", key: "k" },
        tx,
      );
      await tx
        .update(_taskWatches)
        .set({ createdAt: new Date(0) })
        .where(eq(_taskWatches.id, orphan.id));
      await routeEvents(tx, [{ kind: "flagged", taskId: root, summary: "c" }]);
      let error: string | null = null;
      try {
        await deliver(tx, orphan.id, fake.ports);
      } catch (err) {
        error = (err as Error).message;
      }
      return { out, error };
    });
    expect(got.out.kind).toBe("delivered");
    // Rows routed in one transaction share their timestamp: the batch is the
    // SET, its order within one ingest is the id tiebreak.
    expect(fake.batches.map((b) => b.map((e) => e.kind).sort())).toEqual([
      ["asking", "reported"],
    ]);
    expect(got.error).toContain('no WatchHandler "nobody"');
  });
});

describe("tree watch", () => {
  test("the latest conversation on the root takes the agent watch over, leaving a code watch alone", async () => {
    const got = await worktreeDbScenario(async (tx) => {
      const root = await task(tx, null);
      const first = await conversation(tx, root, "waiting");
      const second = await conversation(tx, root, "starting");
      const code = await watchTask(
        root,
        { kind: "code", handler: "test.handler", key: "k" },
        tx,
      );
      await takeOverTreeWatch(root, first, tx);
      await takeOverTreeWatch(root, first, tx);
      const afterFirst = await tx
        .select()
        .from(_taskWatches)
        .where(eq(_taskWatches.taskId, root));
      await takeOverTreeWatch(root, second, tx);
      const afterSecond = await tx
        .select()
        .from(_taskWatches)
        .where(eq(_taskWatches.taskId, root));
      return { code: code.id, afterFirst, afterSecond };
    });
    const agentWatches = (rows: typeof got.afterFirst) =>
      rows.filter((r) => r.id !== got.code);
    // Idempotent: one agent watch, held by the first conversation.
    expect(
      agentWatches(got.afterFirst).map((r) => r.watcherConversationId),
    ).toEqual([expect.any(String)]);
    // Handed over (same watch, new owner), not a second watch.
    const [before] = agentWatches(got.afterFirst);
    const [after] = agentWatches(got.afterSecond);
    expect(agentWatches(got.afterSecond)).toHaveLength(1);
    expect(after!.id).toBe(before!.id);
    expect(after!.watcherConversationId).not.toBe(
      before!.watcherConversationId,
    );
    expect(got.afterSecond.some((r) => r.id === got.code)).toBe(true);
  });
});

describe("task managers", () => {
  const managerOf = (tx: Tx) => async (taskId: string) =>
    (await tasksManager.get(taskId, tx))?.managerTaskId ?? null;

  test("a task another task's live agent watches is managed by that task; its own agent, a code watcher, an ended watch and a done watcher manage nothing", async () => {
    const got = await worktreeDbScenario(async (tx) => {
      const manager = managerOf(tx);
      const root = await task(tx, null);
      const other = await task(tx, null);
      const child = await task(tx, root);
      const otherConv = await conversation(tx, other, "waiting");
      const childConv = await conversation(tx, child, "working");

      // The child's own agent and a code watcher on the child: nobody
      // else's agent.
      await watchTask(
        child,
        { kind: "conversation", conversationId: childConv },
        tx,
      );
      await watchTask(child, { kind: "code", handler: "h", key: "k" }, tx);
      const unmanaged = await manager(child);

      // Another task's agent watches it.
      const w = await watchTask(
        child,
        { kind: "conversation", conversationId: otherConv },
        tx,
      );
      const managed = await manager(child);

      // Its conversation ending, then coming back (the status job's refresh).
      await setStatus(tx, otherConv, "done");
      await refreshTaskManagers(tx, [child]);
      const watcherDone = await manager(child);
      await setStatus(tx, otherConv, "waiting");
      await refreshTaskManagers(tx, [child]);
      const watcherBack = await manager(child);

      await endWatch(w.id, tx);
      const ended = await manager(child);
      return { other, unmanaged, managed, watcherDone, watcherBack, ended };
    });
    expect(got.unmanaged).toBeNull();
    expect(got.managed).toBe(got.other);
    expect(got.watcherDone).toBeNull();
    expect(got.watcherBack).toBe(got.other);
    expect(got.ended).toBeNull();
  });

  test("a supervisor root owns its whole tree: the nearest live watch above manages, and a sub-supervisor ending hands its tasks up one level", async () => {
    const got = await worktreeDbScenario(async (tx) => {
      const manager = managerOf(tx);
      const root = await task(tx, null);
      const sub = await task(tx, root);
      const leaf = await task(tx, sub);
      const rootConv = await conversation(tx, root, "waiting");
      const subConv = await conversation(tx, sub, "working");
      await conversation(tx, leaf, "waiting");

      // The root's tree watch covers everything below it, but not the root.
      await takeOverTreeWatch(root, rootConv, tx);
      const tree = [
        await manager(root),
        await manager(sub),
        await manager(leaf),
      ];

      // The sub-supervisor watches what it filed: the nearer watch wins.
      await watchTask(
        leaf,
        { kind: "conversation", conversationId: subConv },
        tx,
      );
      const nearer = await manager(leaf);

      // The sub-supervisor's conversation ends: up one level.
      await setStatus(tx, subConv, "done");
      await refreshTaskManagers(tx, [leaf]);
      const subDone = await manager(leaf);

      // A task filed later under the tree (the created job's refresh).
      const late = await task(tx, sub);
      await refreshTaskManagers(tx, [late]);
      const lateManager = await manager(late);

      // The root's conversation ending releases the whole tree (the status
      // job refreshes from the root's watch, covering its subtree).
      await setStatus(tx, rootConv, "done");
      await refreshTaskManagers(tx, [root]);
      const released = [
        await manager(sub),
        await manager(leaf),
        await manager(late),
      ];
      return { root, sub, tree, nearer, subDone, lateManager, released };
    });
    expect(got.tree).toEqual([null, got.root, got.root]);
    expect(got.nearer).toBe(got.sub);
    expect(got.subDone).toBe(got.root);
    expect(got.lateManager).toBe(got.root);
    expect(got.released).toEqual([null, null, null]);
  });
});
