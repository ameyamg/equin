import { databaseForkedAt } from "@plugins/database/plugins/fork-point/server";
import {
  sleptDuring,
  stampOfWallInstant,
} from "@plugins/infra/plugins/host/plugins/machine-sleep/server";
import { clockStampNow } from "@plugins/packages/plugins/sleep-clock/core";
import { awakeBetween } from "@plugins/packages/plugins/sleep-clock/plugins/stamp/core";
import { dirname } from "node:path";
import { z } from "zod";
import {
  getConversation,
  listConversationsForInfra,
  updateConversation,
  markConversationGone,
  markConversationClosed,
  setConversationHibernated,
} from "@plugins/tasks/plugins/tasks-core/server";
import {
  conversationName,
  type Conversation,
} from "@plugins/tasks/plugins/tasks-core/core";
import { recordNotification } from "@plugins/shell/plugins/notifications/server";
import { conversationRoute } from "@plugins/conversations/core";
import { agentManagerApp } from "@plugins/apps/plugins/agent-manager/plugins/shell/core";
import { recordReport } from "@plugins/reports/plugins/engine/server";
import { spawnFailures } from "@plugins/conversations/plugins/spawn-failure/server";
import { describeSpawnFailure } from "@plugins/conversations/plugins/spawn-failure/core";
import { isTransientDbError } from "@plugins/database/server";
import {
  runInRootContext,
  runTracked,
} from "@plugins/infra/plugins/runtime-profiler/core";
import { defineJob } from "@plugins/infra/plugins/jobs/server";
import { createSemaphore } from "@plugins/packages/plugins/semaphore/core";
import {
  untimedStep,
  type BootStep,
} from "@plugins/framework/plugins/server-core/core";
import { Runtime, type RuntimeInspection, type RuntimeSignal } from "./runtime";
import { deliverHeldTurnsJob } from "./deliver-held-turns-job";
import { spawnConversationJob } from "./spawn-job";
import { spawnsHoldingStarting } from "./spawn-handover";
import { isOwnConversation } from "./conversation-ownership";
import {
  inlineLaunchesInFlight as inlineLaunchesInFlightOf,
  inlineLaunchMark,
  pruneInlineLaunchStamps,
} from "./inline-launch";
import {
  readQuestionHolds,
  reapQuestionHolds,
  type QuestionHold,
} from "./question-hold";
import {
  planConversationUpdate,
  sessionCandidate,
  type Liveness,
  type UpdatePlan,
} from "./plan-update";
import {
  pendingTurnsSince,
  latestSubmitAt,
  onStatusEvidence,
} from "@plugins/conversations/plugins/turn-ledger/server";
import {
  findTranscriptPath,
  onSessionTranscriptWritten,
  refreshConversationChain,
  reportForeignSession,
} from "@plugins/conversations/plugins/transcript-watcher/server";
import { recordSessionId } from "@plugins/conversations/plugins/session-chain/server";
import { claudeTranscriptPath } from "@plugins/infra/plugins/paths/server";

// Keeps every conversation row's status, waitingFor and session id in step
// with its live agent session — from PUSH SIGNALS, not a poll.
//
//   - Each runtime delivers signals (`ConversationRuntime.subscribe`): for sdk,
//     a new line in an agent's event log. A signal only names WHO may have
//     changed; it accumulates in a
//     pending set and one batch at a time is reconciled: one `inspect()` per
//     runtime for the whole batch, the rows by id, then the pure decision
//     (plan-update.ts) per row. A burst of signals costs one batch, not N.
//   - Recovery from a missed signal (a watcher dropped an event, the backend was
//     down, a state with no signal — a "starting" row that never came up): one `reconcileAll()` at boot, and the every-minute
//     `conversations.status-sweep` job.
//
// Every reconcile — batches, the boot one, the sweep — runs through one
// one-at-a-time gate and reads the DB inside its turn, so the last writer is
// always the freshest read.
const reconcileGate = createSemaphore(1);

type LiveEntry = RuntimeInspection & { runtime: string };

interface LiveSnapshot {
  next: Map<string, LiveEntry>;
  failedRuntimes: Set<string>;
  /**
   * The "starting" rows whose spawn job was still coming just before the
   * runtimes were asked, and had not handed the row over (`spawn-handover.ts`).
   */
  spawnsInFlight: ReadonlySet<string>;
  /** The rows with an inline launch running in this backend, read at the same point. */
  inlineLaunchesInFlight: ReadonlySet<string>;
  /** This database's fork point: which of the rows are its own to classify. */
  forkedAt: Date | null;
}

/**
 * Ask every runtime what is live: all of it (`ids` omitted), or just `ids`. A
 * runtime that throws is recorded as failed — its conversations' state is
 * unknown, and the decision leaves them untouched.
 */
async function collectLive(
  rows: readonly Conversation[],
  /** `inlineLaunchMark()`, taken before `rows` were read. */
  mark: number,
  step: BootStep,
  ids?: readonly string[],
): Promise<LiveSnapshot> {
  // Asked FIRST: a spawn that finishes after this read has a session the
  // runtimes below report, so a starting row is never seen with neither.
  const starting = rows.filter((r) => r.status === "starting").map((r) => r.id);
  const spawnsInFlight = spawnsHoldingStarting(
    starting,
    await step("spawns-in-flight", () =>
      spawnConversationJob.inFlight(starting),
    ),
    rows.filter((r) => r.status !== "starting").map((r) => r.id),
  );
  const inlineLaunchesInFlight = inlineLaunchesInFlightOf(
    rows
      .filter((r) => r.status === "starting" || r.resumingSince !== null)
      .map((r) => r.id),
    mark,
  );
  const forkedAt = await step("fork-point", () => databaseForkedAt());
  const merged = new Map<string, LiveEntry>();
  const failedRuntimes = new Set<string>();
  for (const runtime of Runtime.all()) {
    let entries: Map<string, RuntimeInspection>;
    try {
      entries = await step(`${ids ? "inspect" : "list"}:${runtime.id}`, () =>
        ids ? runtime.inspect(ids) : runtime.list(),
      );
    } catch (err) {
      failedRuntimes.add(runtime.id);
      console.error(
        `[conversations.status] runtime "${runtime.id}" ${ids ? "inspect" : "list"} failed`,
        err,
      );
      // eslint-disable-next-line promise-safety/no-bare-catch
      await recordReport({
        kind: "crash",
        source: "server-caught",
        message: `Runtime "${runtime.id}" ${ids ? "inspect" : "list"} failed: ${err instanceof Error ? err.message : String(err)}`,
        data: {
          errorType: "RuntimeListError",
          label: "conversations.status.runtimeList",
        },
      }).catch((e) => {
        console.error("[conversations.status] recordReport failed", e);
      });
      continue;
    }
    for (const [id, info] of entries) {
      if (merged.has(id)) {
        console.warn(
          `[conversations.status] conversation "${id}" claimed by multiple runtimes; last wins`,
        );
      }
      merged.set(id, { ...info, runtime: runtime.id });
    }
  }
  return {
    next: merged,
    failedRuntimes,
    spawnsInFlight,
    inlineLaunchesInFlight,
    forkedAt,
  };
}

/**
 * Should this conversation adopt `candidate` as its live session id? Only once
 * its transcript exists — in THIS conversation's projects dir.
 *
 * Runs only on the rare reconcile where the runtime reports an id different
 * from the stored one (`sessionCandidate`), never on the steady-state path, and
 * costs one `access`: the transcript is looked up where the conversation's
 * working directory files it (`findTranscriptPath`), not searched for.
 *
 * Otherwise a freshly-resumed session that dies before the user types anything
 * would overwrite the (still-resumable) id with one that has no transcript on
 * disk, breaking the next Resume. The refusal is only "not yet": `planFor`
 * records it in `awaitingTranscript`, and the transcript's birth wakes the
 * conversation again.
 *
 * The lookup is also the ownership gate. All of a conversation's sessions run
 * in its one worktree, so a session whose transcript is anywhere else is
 * somebody else's — `conv-1786969506-7e03` adopted a stranger's session on
 * 2026-08-19 when this gate searched every projects dir
 * (`research/2026-08-19-global-pane-session-ownership.md`). Such an id is
 * never found here; its birth in another dir is reported (see
 * `startStatusReconciler`).
 */
async function sessionGate(
  row: Conversation,
  candidate: string,
): Promise<"accepted" | "no-transcript" | "no-workspace"> {
  // No checkout path yet: nothing names the transcript's dir. Not awaited —
  // the sweep asks again once the attempt has its path.
  if (row.worktreePath === "") return "no-workspace";
  return (await findTranscriptPath(row.worktreePath, candidate)) === null
    ? "no-transcript"
    : "accepted";
}

/**
 * Whether a live agent runs the row's own session while that session has no
 * transcript on disk: started over under its id (see `awaitingTranscript`'s
 * `reborn`). Asked of every live row whose runtime names its own session —
 * one `access` per such row per reconcile (~45 a minute on main's sweep).
 */
async function ownSessionUnwritten(
  row: Conversation,
  liveness: Liveness,
): Promise<boolean> {
  if (liveness.kind !== "live") return false;
  if (row.claudeSessionId === null || row.worktreePath === "") return false;
  if (liveness.info.claudeSessionId !== row.claudeSessionId) return false;
  return (
    (await findTranscriptPath(row.worktreePath, row.claudeSessionId)) === null
  );
}

// Conversation id → the session id it was refused ONLY because that session's
// transcript did not exist yet, and where that transcript is expected. The CLI
// writes the sessions file (the signal that woke the reconcile) a moment
// BEFORE it creates `<sessionId>.jsonl`, and no later sessions-file write is
// due until the turn ends — so without a wake on the transcript's birth the id
// waited for the turn end or the sweep
// (research/2026-10-07-conversations-status-shadow-audit-retirement.md, class A).
// Kept current by every plan of the row (`planFor`); bounded by the active rows.
//
// `reborn`: the session is the row's OWN, started over with no file yet (a
// rewind or a Stop back to the first message, `runtime-sdk`'s start-over). No
// id is adopted at its birth, so nothing else would refresh the chain: a
// transcript room opened meanwhile resolved no file and waits, pending, for
// `refreshConversationChain` — which the birth now fires.
const awaitingTranscript = new Map<
  string,
  { sessionId: string; expectedPath: string; reborn: boolean }
>();

/**
 * The conversations a batch of written transcripts can wake: each waiting on
 * a session written right where it expected. One written anywhere else will
 * never be found by the gate — waking would refuse it again — so it is
 * reported instead: another conversation's session offered to this one, or
 * Claude Code naming projects dirs differently from `claudeProjectDirName`
 * (then every new conversation lands here).
 */
function awaitingWritten(
  written: ReadonlyMap<string, string>,
): { conversationId: string; reborn: boolean }[] {
  const out: { conversationId: string; reborn: boolean }[] = [];
  for (const [conversationId, awaited] of awaitingTranscript) {
    const path = written.get(awaited.sessionId);
    if (path === undefined) continue;
    if (path === awaited.expectedPath) {
      out.push({ conversationId, reborn: awaited.reborn });
      continue;
    }
    reportForeignSession({
      reason: "directory-mismatch",
      conversationId,
      foreignSessionId: awaited.sessionId,
      foreignDir: dirname(path),
      anchorDir: dirname(awaited.expectedPath),
    });
  }
  return out;
}

function livenessOf(row: Conversation, live: LiveSnapshot): Liveness {
  const entry = live.next.get(row.id);
  if (entry) {
    switch (entry.kind) {
      case "live":
        return { kind: "live", info: entry.info };
      case "unverified":
        return { kind: "unknown", reason: entry.reason };
    }
  }
  return live.failedRuntimes.has(row.runtime)
    ? {
        kind: "unknown",
        reason: `the "${row.runtime}" runtime did not answer`,
      }
    : { kind: "absent" };
}

/** One conversation's plan, with the async session-id gate run first. */
async function planFor(
  row: Conversation,
  live: LiveSnapshot,
  holds: ReadonlyMap<string, QuestionHold>,
  submits: ReadonlyMap<string, Date>,
  pending: ReadonlyMap<string, Date>,
): Promise<{ plan: UpdatePlan; liveness: Liveness }> {
  const liveness = livenessOf(row, live);
  const candidate = sessionCandidate(row, liveness);
  const gate = candidate === null ? null : await sessionGate(row, candidate);
  const plan = planConversationUpdate(row, liveness, {
    forkedAt: live.forkedAt,
    now: Date.now(),
    sleptDuring: (start, end) => sleptDuring(start, end) ?? 0,
    sessionAccepted: gate === "accepted",
    questionHold: holds.get(row.id) ?? null,
    lastSubmitAt: submits.get(row.id) ?? null,
    pendingTurnSince: pending.get(row.id) ?? null,
    spawnInFlight: live.spawnsInFlight.has(row.id),
    inlineLaunchInFlight: live.inlineLaunchesInFlight.has(row.id),
  });
  const rowStaysLive = plan.kind === "noop" || plan.kind === "patch";
  if (candidate !== null && gate === "no-transcript" && rowStaysLive) {
    awaitingTranscript.set(row.id, {
      sessionId: candidate,
      expectedPath: claudeTranscriptPath(row.worktreePath, candidate),
      reborn: false,
    });
  } else if (
    candidate === null &&
    rowStaysLive &&
    (await ownSessionUnwritten(row, liveness))
  ) {
    awaitingTranscript.set(row.id, {
      sessionId: row.claudeSessionId!,
      expectedPath: claudeTranscriptPath(
        row.worktreePath,
        row.claudeSessionId!,
      ),
      reborn: true,
    });
  } else {
    awaitingTranscript.delete(row.id);
  }
  return { plan, liveness };
}

async function apply(row: Conversation, plan: UpdatePlan): Promise<void> {
  const { id } = row;
  // A hibernation resume whose process ended (closed, gone, or never came up
  // and hibernated again) holds nothing any more: release it, keeping its held
  // turns for the next resume, which flushes them.
  if (
    row.resumingSince !== null &&
    (plan.kind === "closed" ||
      plan.kind === "gone" ||
      plan.kind === "hibernate")
  ) {
    await updateConversation(id, { resumingSince: null });
  }
  switch (plan.kind) {
    case "noop":
      return;
    case "closed":
      await markConversationClosed(id);
      return;
    case "hibernate":
      await setConversationHibernated(id, new Date());
      if (plan.endTurn || plan.clearUnverified) {
        await updateConversation(id, {
          ...(plan.endTurn
            ? { status: "waiting" as const, waitingFor: null }
            : {}),
          ...(plan.clearUnverified ? { statusUnverifiedSince: null } : {}),
        });
      }
      return;
    case "gone":
      // A "starting" row that never came up AND has no session to resume:
      // runtime.create's error path didn't run (server killed mid-create, the
      // pane vanished before the first reconcile, a future path that bypassed
      // handle-create's wrapper). The originating exception — if any — was
      // already reported by process-hooks; this is a separate signal that the
      // safety net actually fired.
      //
      // Its identity is its cause. When the spawn job recorded why the launch
      // failed, that sentence leads the message and no errorType is set, so
      // the crash fingerprint is the normalized message (ids and numbers
      // stripped): one report per distinct cause, each counting its own
      // repeats. Without a recorded cause, the declared StuckStartingError
      // type keeps every such sweep on the one report it has always had.
      if (plan.stuckStartingMs !== null) {
        const stuckFor = `${Math.round(plan.stuckStartingMs / 1000)}s`;
        const failure = await spawnFailures.get(id);
        // eslint-disable-next-line promise-safety/no-bare-catch
        await recordReport({
          kind: "crash",
          source: "server-caught",
          message: failure
            ? `Conversation never started — ${describeSpawnFailure(failure)} (${id} swept from "starting" to gone after ${stuckFor})`
            : `Conversation ${id} never started: ${stuckFor} after its launch, no spawn job or inline create is still coming for it, no session is live, there is nothing to resume, and its spawn recorded no failure — sweeping to gone`,
          data: {
            errorType: failure ? null : "StuckStartingError",
            label: "conversations.status.startingTimeout",
          },
        }).catch((e) => {
          console.error("[conversations.status] recordReport failed", e);
        });
        // The user's half: the launch they asked for never came up. Sent
        // here — the spawn's final failure, once every retry has given up —
        // never per attempt.
        await recordNotification({
          type: "conversation",
          category: "conversations",
          title: "Couldn't start conversation",
          description: "",
          subjectId: id,
          subjectName: conversationName(row),
          detail: failure
            ? describeSpawnFailure(failure)
            : `its launch ended without a session (${stuckFor} after it was asked)`,
          variant: "error",
          linkTo: conversationRoute.link(agentManagerApp, { convId: id }),
          dedupeKey: `conversation-start-failed:${id}`,
        });
      }
      await markConversationGone(id);
      return;
    case "patch":
      break;
  }

  // An adopted session id is written twice — the tail on the row, the link in
  // the chain — in ONE transaction: one commit, so every transcript read
  // (which reads both) reloads once, and none ever sees the tail without its
  // link. The chain's `seenAt` is that transaction's start: one id per
  // transaction, so the chain's order holds.
  const adopted = plan.adoptedSessionId;
  await updateConversation(
    id,
    plan.patch,
    adopted
      ? { alongside: (tx) => recordSessionId(id, adopted, tx) }
      : undefined,
  );

  // Its agent holds a turn it will not start: the status now says stuck, and
  // the cause — a Claude Code wedged while alive — is worth an investigation.
  if (plan.stuckSince) {
    await recordReport({
      kind: "conversation-stuck-turn",
      source: "server-caught",
      message: `${id}: its agent has rested since ${plan.stuckSince.toISOString()} holding a turn it never started`,
      data: { conversationId: id, since: plan.stuckSince.toISOString() },
    });
  }

  // The agent came up (`agentCameUp`): deliver any turn sent while there was
  // none to take it (turns.ts) — out of `starting`, out of a hibernation
  // resume, or out of `gone` (a spawn job that outlived the starting sweep
  // launched it anyway: conv-1793754150-6mltwn, 2026-11-04, whose held message
  // stayed held under a working agent). A row swept to gone/done keeps its
  // held turns until then. Enqueued AFTER the status write on purpose — the
  // write is an UPDATE of the row every accept locks, so a turn the accept
  // held before it is already committed when the flush looks, and a turn
  // accepted after it saw the new status and was sent directly.
  if (plan.agentCameUp) {
    await deliverHeldTurnsJob.enqueue({ conversationId: id });
  }

  // `conversations.claude_session_id` is the live TAIL (what `claude --resume`
  // hands back); the chain is the full ordered history the transcript readers
  // merge. Every id the reconciler adopts — including the first, since `null →
  // sid` flows through this same branch — was appended above with the tail,
  // behind the adoption gate, so neither a session with no file on disk nor one
  // whose file lives in another conversation's directory ever enters the chain.
  if (adopted) {
    // Let any live subscriber follow the new file now, rather than at the next
    // 30s watcher reconcile.
    await refreshConversationChain(id);
  }
}

/** Reconcile `rows` (active rows). Inside the gate. */
async function reconcileRows(
  rows: Conversation[],
  live: LiveSnapshot,
  step: BootStep,
): Promise<void> {
  // Held questions first retire the ones whose holder died (the agent process
  // can die mid-question), then are read once for the whole batch.
  // Independent reads, so they go together: one round trip, not four.
  const ids = rows.map((r) => r.id);
  const [holds, submits, pending] = await step("turn-state", () =>
    Promise.all([
      reapQuestionHolds(ids).then(() => readQuestionHolds(ids)),
      latestSubmitAt(ids),
      pendingTurnsSince(ids),
    ]),
  );
  // One step for the loop, not one per row: a boot reconciles dozens of rows.
  await step("plan-apply", async () => {
    for (const row of rows) {
      const { plan } = await planFor(row, live, holds, submits, pending);
      await apply(row, plan);
    }
  });
}

/**
 * How long a closed conversation's own close may take to stop its agent
 * before the sweep does: every close stops it straight after marking the row
 * `done` (exit_clean's finalize, the close endpoint's teardown), bounded by the
 * runtime's own stop (the sdk runtime's: 15 s, then SIGKILL). Past this, that
 * stop did not happen.
 */
const CLOSE_STOP_GRACE_MS = 60_000;

/**
 * Stop every agent still running for a `done` conversation — the backstop for
 * a close whose own stop never ran — or for a conversation whose row is gone
 * (a runtime lists those too). `done` rows are not planned (a close is
 * final, `planConversationUpdate`) and not even read here (`rows` are the
 * active ones), so before this nothing ever looked at them again: an
 * exit_clean finalize that failed before its stop (2026-11-08:
 * conv-1794151725-hdw3rp, its `git log` killed mid-run, the job dead after
 * its retries) left the agent and its Claude Code running for ten days.
 *
 * Read from the full `list()` the runtimes answered — every agent alive in
 * this backend's namespace, whatever its row's status — so it costs nothing
 * while every live agent belongs to an active row. A conversation an inline
 * launch has touched since `mark` (a resume of a closed conversation turns it
 * `starting` before it launches) is left to that launch.
 */
async function stopAgentsOfClosed(
  rows: readonly Conversation[],
  live: LiveSnapshot,
  mark: number,
): Promise<void> {
  const active = new Set(rows.map((r) => r.id));
  const strays = [...live.next].filter(([id]) => !active.has(id));
  if (strays.length === 0) return;
  const launching = inlineLaunchesInFlightOf(
    strays.map(([id]) => id),
    mark,
  );
  const now = clockStampNow();
  for (const [id, entry] of strays) {
    if (launching.has(id)) continue;
    const row = await getConversation(id);
    if (row === null) {
      // No row claims this agent at all: its conversation was deleted with
      // its task (a task row deleted outright cascades to its conversations —
      // a decision's side chat goes with its decision, decisions/ask's
      // chat-lifetime trigger), or this worktree's DB was forked from main
      // again and its own rows went with it — nothing can show the agent. A runtime lists only this backend's own
      // agents, and every launch writes its row before its agent starts, so
      // nothing else will ever stop it. Expected, so no report.
      await Runtime.get(entry.runtime).delete(id);
      continue;
    }
    if (row.status !== "done") continue;
    if (!isOwnConversation(row, live.forkedAt)) continue;
    // A row closed before `statusSince` was recorded: long ago.
    const closedAt = row.statusSince ?? row.endedAt;
    // Awake time: a nap inside the grace is not the close failing to stop it.
    const closedFor =
      closedAt === null
        ? null
        : awakeBetween(stampOfWallInstant(closedAt.getTime(), now), now);
    if (closedFor !== null && closedFor.awakeMs < CLOSE_STOP_GRACE_MS) continue;
    const closedForMs = closedFor?.wallMs ?? null;
    await Runtime.get(row.runtime).delete(id);
    await recordReport({
      kind: "crash",
      source: "server-caught",
      message: `Conversation ${id} was closed ${closedForMs === null ? "at an unrecorded time" : `${String(Math.round(closedForMs / 60_000))} min ago`} but its agent was still running — its close never stopped it; stopped now`,
      data: {
        errorType: "AgentOutlivedClose",
        label: "conversations.status.stopClosed",
      },
    });
  }
}

/**
 * Today's whole-world reconcile: every live session against every active row.
 * `step` times its parts when the boot hook runs it (`startStatusReconciler`).
 */
function reconcileAll(step: BootStep): Promise<void> {
  return reconcileGate.run(async () => {
    // Every signal so far is answered by the reads below (rows and runtimes
    // are both read after it), so a batch still pending would only repeat them.
    pendingAll = false;
    pendingIds.clear();
    const mark = inlineLaunchMark();
    const rows = await step("rows", () => listConversationsForInfra());
    const live = await step("collect-live", (inner) =>
      collectLive(rows, mark, inner),
    );
    await reconcileRows(rows, live, step);
    await step("stop-closed", () => stopAgentsOfClosed(rows, live, mark));
    // The gate runs one reconcile at a time, so no older mark is still read.
    pruneInlineLaunchStamps(mark);
  });
}

/**
 * Reconcile just `ids`: the rows by id, then one inspect per runtime for the
 * batch. Only this backend's own rows are inspected, so a batch naming none of
 * them spawns nothing.
 */
function reconcileIds(ids: readonly string[]): Promise<void> {
  return reconcileGate.run(async () => {
    const mark = inlineLaunchMark();
    const rows = await listConversationsForInfra({ ids });
    if (rows.length === 0) return;
    const live = await collectLive(
      rows,
      mark,
      untimedStep,
      rows.map((r) => r.id),
    );
    await reconcileRows(rows, live, untimedStep);
  });
}

// Signals accumulate here between batches. A signal that arrives while a batch
// is draining joins the next one, so a burst of N signals costs one batch.
const pendingIds = new Set<string>();
let pendingAll = false;
let draining = false;
// Until the boot reconcile has run, signals only accumulate: the boot catch-up
// signals every agent it applied lines for, and that one reconcile, reading
// after them, answers them all — reconciled as they came, each would be done
// twice, the boot reconcile waiting behind them at the gate.
let booted = false;

/**
 * Ask for `conversationIds` to be reconciled now — the same wake a runtime
 * signal is, for a state change the runtime cannot see (a question hold opened,
 * answered or released). Joins the pending batch; never waits.
 */
export function requestStatusReconcile(conversationIds: string[]): void {
  onSignal({ conversationIds });
}

function onSignal(signal: RuntimeSignal): void {
  if ("conversationIds" in signal) {
    for (const id of signal.conversationIds) pendingIds.add(id);
  } else {
    pendingAll = true;
  }
  startDrain();
}

/**
 * Start the next batch of pending signals, unless one is already running (or
 * boot has not reconciled yet). A batch that ends starts the next, so signals
 * that arrive while one runs join the following batch: a burst of N signals
 * costs one batch per round, not N.
 *
 * EACH BATCH is its own `conversations:status-reconcile` op, judged on its own
 * work; the batches of a burst are summed by op-time like any repeated op.
 * The whole drain used to be one op, so a storm read as one run doing all of
 * it (2026-12-04 18:52–18:53 UTC, 26 agents waking at once: "27 s of its own"
 * in a 32 s drain while the whole backend used ~16 s of CPU on every thread,
 * at a host load of 125 on 18 cores; report-1796263313-azzkzc). Each batch is
 * started in the root context: the signal that happens to start it (a
 * catch-up, a held-turn delivery) is not its parent — it answers every signal
 * pending, and the drain outlives the one that started it. Root is also
 * outside the boot hook that releases the first batch, so no
 * `outlivesBootHook` is owed.
 */
function startDrain(): void {
  if (!booted || draining) return;
  const batch = takeBatch();
  if (batch === null) return;
  draining = true;
  runInRootContext(() => {
    void runTracked("conversations:status-reconcile", async () => {
      try {
        await batch();
      } catch (err) {
        // Transient = central is restarting / catching up. This batch's
        // signals are dropped and the sweep re-derives them within a minute;
        // logging would just spam the recovery window. Anything else is loud.
        if (!isTransientDbError(err)) throw err;
      } finally {
        draining = false;
        startDrain();
      }
    });
  });
}

/** Take every pending signal as one batch, or null when none is pending. */
function takeBatch(): (() => Promise<void>) | null {
  if (pendingAll) {
    pendingAll = false;
    pendingIds.clear();
    return () => reconcileAll(untimedStep);
  }
  if (pendingIds.size === 0) return null;
  const ids = [...pendingIds];
  pendingIds.clear();
  return () => reconcileIds(ids);
}

/**
 * Subscribe to every runtime's signals, then reconcile the whole world once:
 * live state is the runtimes', not ours, so a restart re-derives it — and any
 * transition missed while this backend was down lands here. Fails loudly: a
 * runtime whose signals cannot open would leave its conversations frozen.
 */
export async function startStatusReconciler(step: BootStep): Promise<void> {
  await step("subscribe", async (inner) => {
    for (const runtime of Runtime.all()) {
      await inner(runtime.id, (parts) => runtime.subscribe(onSignal, parts));
    }
  });
  // The one state no runtime signal carries: a refused session id's transcript
  // appearing (see `awaitingTranscript`).
  onSessionTranscriptWritten((written) => {
    const woken = awaitingWritten(written);
    if (woken.length === 0) return;
    onSignal({ conversationIds: woken.map((w) => w.conversationId) });
    for (const { conversationId, reborn } of woken) {
      if (!reborn) continue;
      void runTracked("conversations:reborn-session-refresh", () =>
        refreshConversationChain(conversationId),
      );
    }
  });
  // The ledger's evidence moved: a turn just confirmed submitting is working
  // whatever the runtime's last status write said, and a turn entering or
  // leaving a pending state moves the status with it (see `liveStatusFor`).
  onStatusEvidence((conversationId) => {
    onSignal({ conversationIds: [conversationId] });
  });
  try {
    // The gate's wait (a sweep or batch already reconciling) is inside it.
    await step("reconcile", (inner) => reconcileAll(inner));
  } finally {
    // Even when it threw (the hook fails loudly): signals must not be held
    // for the process's lifetime. What arrived while it ran drains now.
    booted = true;
    startDrain();
  }
}

// The missed-signal backstop, and the one path for the states that have no
// signal at all (a "starting" row whose agent never came up). Every backend reconciles its own rows, so it runs per worktree.
export const conversationsStatusSweepJob = defineJob({
  name: "conversations.status-sweep",
  description:
    "Once a minute, re-reads every agent session and reconciles each conversation's status — the backstop for a push signal that was missed, and for a conversation stuck starting.",
  hold: "instant",
  input: z.object({}),
  event: z.never(),
  dedup: "singleton",
  schedule: { cron: "* * * * *", perWorktree: true },
  maxAttempts: 1,
  run: () => reconcileAll(untimedStep),
});
