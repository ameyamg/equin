import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { defineJob } from "@plugins/infra/plugins/jobs/server";
import { REPO_ROOT } from "@plugins/infra/plugins/paths/plugins/repo-root/core";
import {
  countCommitsBehind,
  readRefSha,
} from "@plugins/release/plugins/bundles/server";
import { _deployDeployments } from "@plugins/apps/plugins/deploy/plugins/deployments/server";
import { readRunningCommit } from "@plugins/apps/plugins/deploy/plugins/remote-deploy/server";
import { windowDue } from "../../core";
import { fileRequest } from "./file";
import { _deployDeploymentsAutoUpdateExt, autoUpdate } from "./tables";

/**
 * File a `window` request for every deployment whose window is due today
 * (`windowDue`: its hour reached on its zone's clock, once a day) and which
 * runs a commit behind main. Left alone: a site that never shipped (its
 * first deploy is the user's) and one running a commit main does not hold
 * (a build the user shipped on purpose).
 *
 * Returns what it filed, for the log.
 */
export async function openWindows(now: Date): Promise<string[]> {
  const ext = _deployDeploymentsAutoUpdateExt;
  const rows = await db
    .select({ deployment: _deployDeployments, window: ext })
    .from(ext)
    .innerJoin(_deployDeployments, eq(_deployDeployments.id, ext.deploymentId));
  const filed: string[] = [];
  for (const { deployment, window } of rows) {
    const due = windowDue(now, window);
    if (!due.due) continue;
    // Today's turn is taken whatever it decides: one decision a day.
    await autoUpdate.update(deployment.id, { lastWindowDay: due.day });
    const running = await readRunningCommit(deployment.id);
    if (running.kind !== "known" || running.behindMain === 0) continue;
    const mainSha = await readRefSha("refs/heads/main", REPO_ROOT);
    if ((await countCommitsBehind(mainSha, running.sha, REPO_ROOT)) !== 0) {
      continue;
    }
    const outcome = await fileRequest({
      deployment,
      needSha: mainSha,
      source: "window",
      requestedBy: null,
    });
    if (outcome.kind === "filed") filed.push(outcome.request.id);
  }
  return filed;
}

/**
 * Hourly, on main only (the jobs default): each deployment's window is an
 * hour on its own zone's clock, read per tick so DST moves nothing — a fixed
 * UTC cron cannot say "04:00 in Paris" all year. A tick missed or late still
 * catches the day (`lastWindowDay`). Nothing signals "it is 4
 * o'clock", so a schedule is the documented exception to no-polling.
 */
export const deployRequestsWindowJob = defineJob({
  name: "deploy-requests.window",
  description:
    "Once an hour, asks for a deploy of every site whose daily auto-update hour it is and which runs behind main.",
  hold: "seconds",
  input: z.object({}),
  event: z.never(),
  dedup: "singleton",
  maxAttempts: 3,
  schedule: { cron: "3 * * * *", catchUpWithinMs: 50 * 60_000 },
  run: async () => {
    await openWindows(new Date());
  },
});
