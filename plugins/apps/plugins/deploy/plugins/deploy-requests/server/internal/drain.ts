import { z } from "zod";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { defineJob } from "@plugins/infra/plugins/jobs/server";
import { defineRefReaction } from "@plugins/infra/plugins/git/plugins/git-watcher/server";
import { runTracked } from "@plugins/infra/plugins/runtime-profiler/core";
import {
  isMain,
  runtimeNamespace,
} from "@plugins/infra/plugins/runtime-identity/core";
import { HttpError } from "@plugins/infra/plugins/endpoints/server";
import { REPO_ROOT } from "@plugins/infra/plugins/paths/plugins/repo-root/core";
import {
  countCommitsBehind,
  readGitProvenance,
} from "@plugins/release/plugins/bundles/server";
import {
  _deployDeployments,
  _deployRuns,
  latestDeployRun,
  onDeployRunChanged,
  startDeployRun,
  type DeployRunListener,
} from "@plugins/apps/plugins/deploy/plugins/deployments/server";
import {
  DeploymentSchema,
  deployRunIdKind,
  deploymentIdKind,
} from "@plugins/apps/plugins/deploy/plugins/deployments/core";
import { readRunningCommit } from "@plugins/apps/plugins/deploy/plugins/remote-deploy/server";
import {
  DEPLOY_REQUESTS_CHANNEL,
  OPEN_DEPLOY_REQUEST_STATUSES,
  settleTaken,
  type TakenRun,
} from "../../core";
import { _deployRequests } from "./tables";

/** Whether the tree at `sha` holds `need` (`need` is `sha` or one of its ancestors). */
async function holds(sha: string, need: string): Promise<boolean> {
  return (await countCommitsBehind(sha, need, REPO_ROOT)) === 0;
}

type RequestRow = typeof _deployRequests.$inferSelect;

/** What the run a `deploying` request points at says of it. */
async function takenRun(req: RequestRow): Promise<TakenRun> {
  if (req.runId === null) return { status: "missing" };
  const [run] = await db
    .select({
      status: _deployRuns.status,
      commitSha: _deployRuns.commitSha,
      message: _deployRuns.message,
    })
    .from(_deployRuns)
    .where(eq(_deployRuns.id, deployRunIdKind.key(req.runId)));
  if (run === undefined) return { status: "missing" };
  switch (run.status) {
    case "running":
      return { status: "running" };
    case "succeeded":
      return {
        status: "succeeded",
        commitSha: run.commitSha,
        holdsNeed:
          run.commitSha !== null && (await holds(run.commitSha, req.needSha)),
      };
    case "failed":
    case "needs-approval":
      return { status: run.status, message: run.message };
  }
}

/** Tell a waiting `./equin deploy update` that these requests moved. */
export async function announce(ids: readonly string[]): Promise<void> {
  for (const id of ids) {
    await db.execute(sql`SELECT pg_notify(${DEPLOY_REQUESTS_CHANNEL}, ${id})`);
  }
}

/** Close an open request — only while it is still in the state this pass read. */
async function closeRequest(
  req: RequestRow,
  set: Partial<RequestRow>,
): Promise<void> {
  await db
    .update(_deployRequests)
    .set(set)
    .where(
      and(
        eq(_deployRequests.id, req.id),
        eq(_deployRequests.status, req.status),
      ),
    );
  await announce([req.id]);
}

/**
 * Settle one deployment's open requests, then start the one update run that
 * serves every request still waiting.
 *
 * 1. A `deploying` request whose run ended takes that run's outcome: live
 *    when what it shipped holds the request's commit, put back once when it
 *    does not (the bundle was pinned before the commit landed), failed or
 *    needs-approval with the run's own words otherwise. Never retried.
 * 2. A `pending` request the site already runs is live.
 * 3. Anything still pending, and no run of ours in flight: `startDeployRun`
 *    with `update` — main's tip, built if needed, behind every deploy gate.
 *    A 409 (the server is busy, maybe with the user's own run) leaves them
 *    pending: that run's end enqueues this job again.
 *
 * Every write is conditional on the status read, so two passes racing on one
 * deployment cannot overwrite each other; the claim's INSERT is the lock on
 * the run itself.
 */
export async function drainDeployment(deploymentId: string): Promise<void> {
  if (!isMain()) {
    throw new Error(
      `deploy-requests.drain ran on ${runtimeNamespace()}: only main drains (startDraining and the route are main-only), since a run ships the code of the backend that starts it`,
    );
  }
  const [row] = await db
    .select()
    .from(_deployDeployments)
    .where(eq(_deployDeployments.id, deploymentIdKind.key(deploymentId)));
  if (row === undefined) return;
  const open = await db
    .select()
    .from(_deployRequests)
    .where(
      and(
        eq(_deployRequests.deploymentId, row.id),
        inArray(_deployRequests.status, [...OPEN_DEPLOY_REQUEST_STATUSES]),
      ),
    );
  if (open.length === 0) return;

  const now = new Date();
  let inFlight = false;
  const waiting: RequestRow[] = [];
  for (const req of open) {
    if (req.status === "pending") {
      waiting.push(req);
      continue;
    }
    const settled = settleTaken(
      { attempts: req.attempts, needSha: req.needSha, runId: req.runId ?? "" },
      await takenRun(req),
    );
    switch (settled.kind) {
      case "keep":
        inFlight = true;
        break;
      case "live":
        await closeRequest(req, {
          status: "live",
          message: settled.message,
          finishedAt: now,
        });
        break;
      case "end":
        await closeRequest(req, {
          status: settled.status,
          message: settled.message,
          finishedAt: now,
        });
        break;
      case "repend":
        await closeRequest(req, { status: "pending", runId: null });
        waiting.push({ ...req, status: "pending", runId: null });
        break;
    }
  }
  if (waiting.length === 0) return;

  const running = await readRunningCommit(row.id);
  const stillWaiting: RequestRow[] = [];
  for (const req of waiting) {
    if (running.kind === "known" && (await holds(running.sha, req.needSha))) {
      await closeRequest(req, {
        status: "live",
        message: `already running ${running.sha.slice(0, 10)}`,
        finishedAt: now,
      });
    } else {
      stillWaiting.push(req);
    }
  }
  if (stillWaiting.length === 0 || inFlight) return;

  // The update builds from this checkout's working tree. An agent's request
  // may ship only what main's commits hold, so uncommitted files (the user's
  // own edits in main's checkout) stop it: the user deploys those themselves.
  if ((await readGitProvenance(REPO_ROOT)).commitDirty) {
    for (const req of stillWaiting) {
      await closeRequest(req, {
        status: "needs-approval",
        message:
          "main's checkout has uncommitted changes, and an update builds from the working tree — a request ships only committed code. Commit or clean main's checkout (or deploy from the Deploy app yourself), then ask again.",
        finishedAt: now,
      });
    }
    return;
  }

  let runId: string;
  try {
    const run = await startDeployRun({
      deployment: DeploymentSchema.parse(row),
      body: { verb: "update" },
    });
    runId = run.id;
  } catch (err) {
    // The server is held by another run; its end re-enqueues this pass.
    if (err instanceof HttpError && err.status === 409) return;
    throw err;
  }
  await db
    .update(_deployRequests)
    .set({
      status: "deploying",
      runId,
      attempts: sql`${_deployRequests.attempts} + 1`,
    })
    .where(
      and(
        inArray(
          _deployRequests.id,
          stillWaiting.map((r) => r.id),
        ),
        eq(_deployRequests.status, "pending"),
      ),
    );
  await announce(stillWaiting.map((r) => r.id));
}

/**
 * One drain pass per deployment, keyed so a burst of filings and run ends
 * folds into one queued pass.
 */
export const deployRequestsDrainJob = defineJob({
  name: "deploy-requests.drain",
  description:
    "Settles a site's waiting deploy requests and starts the one update run that ships them all.",
  hold: "seconds",
  input: z.object({ deploymentId: z.string() }),
  event: z.never(),
  dedup: { key: ({ deploymentId }) => deploymentId },
  maxAttempts: 3,
  run: ({ input }) => drainDeployment(input.deploymentId),
});

/** Every deployment with an open request — what a run's end, or a boot, re-drains. */
async function deploymentsWithOpenRequests(): Promise<string[]> {
  const rows = await db
    .selectDistinct({ deploymentId: _deployRequests.deploymentId })
    .from(_deployRequests)
    .where(inArray(_deployRequests.status, [...OPEN_DEPLOY_REQUEST_STATUSES]));
  return rows.map((r) => r.deploymentId);
}

async function drainAllOpen(): Promise<void> {
  for (const deploymentId of await deploymentsWithOpenRequests()) {
    await deployRequestsDrainJob.enqueue({ deploymentId });
  }
}

/**
 * Re-drain when main advances: a pass whose every attempt failed (a git or
 * database error) leaves its requests waiting, and main moving is the next
 * fact that changes their answer — never a timer.
 */
export const drainOnMainAdvance = defineRefReaction({
  name: "deploy-requests.drain-on-main",
  refName: "refs/heads/main",
  run: async () => {
    if (isMain()) await drainAllOpen();
  },
});

let stop: (() => void) | null = null;

/**
 * Re-drain whenever a deploy run ends — any run, of any deployment: a run
 * of another site on the same server frees the lock a waiting request needs.
 * And once at boot, for requests whose run ended while no backend listened.
 * Main only.
 */
export async function startDraining(): Promise<void> {
  // Only main drains. A worktree's database is a fork of main's and inherits
  // its open requests; draining them here would deploy the worktree's code.
  if (!isMain()) return;
  const ended = new Set<string>();
  const onRun: DeployRunListener = (run) => {
    if (run.finishedAt === null || ended.has(run.id)) return;
    ended.add(run.id);
    // The listener is synchronous: the enqueues run detached, tracked.
    void runTracked("deploy-requests.drain-after-run", drainAllOpen);
  };
  stop = onDeployRunChanged(onRun);
  // Runs this backend republished at boot, before this listener existed.
  for (const deploymentId of await deploymentsWithOpenRequests()) {
    const run = latestDeployRun(deploymentId);
    if (run !== undefined && run.finishedAt !== null) ended.add(run.id);
  }
  await drainAllOpen();
}

export function stopDraining(): void {
  stop?.();
  stop = null;
}
