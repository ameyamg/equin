import { db } from "@plugins/database/server";
import {
  _deployDeployments,
  latestDeployRun,
  onDeployRunChanged,
} from "@plugins/apps/plugins/deploy/plugins/deployments/server";
import type { DeployRun } from "@plugins/apps/plugins/deploy/plugins/deployments/core";
import { wallNow } from "@plugins/packages/plugins/deadline/core";
import { boxOsCheckServerJob } from "./job";

let stop: (() => void) | null = null;

/**
 * How recently a maintenance run must have ended for its publish to re-probe:
 * the live view republishes each deployment's newest run at boot, and a run
 * that ended long ago must not re-probe on every restart — while one that
 * ended during or just before a restart (main restarts on every push) still
 * must.
 */
const RECENT_END_MS = 15 * 60_000;

/**
 * Re-read a server's OS the moment a maintenance run on it ends (succeeded or
 * failed): its outcome — what it installed, the new boot and kernel, a reboot
 * still pending — is the probe's to read, so the OS row shows it at once
 * instead of at the next six-hourly check. Once per run in this process.
 *
 * The deployments plugin publishes the runs it rebuilds at boot before this
 * plugin is ready to listen, so the runs already there are looked at once
 * when it starts.
 */
export async function startFollowingMaintenance(): Promise<void> {
  const probed = new Set<string>();
  const consider = (run: DeployRun): void => {
    if (run.verb !== "maintain" || run.finishedAt === null) return;
    if (probed.has(run.id)) return;
    const age = wallNow("lookback") - Date.parse(run.finishedAt);
    if (age > RECENT_END_MS) return;
    probed.add(run.id);
    // The listener is synchronous; the enqueue is a job row, whose failure
    // is the job system's to surface.
    void boxOsCheckServerJob.enqueue({ serverId: run.serverId });
  };
  stop = onDeployRunChanged(consider);
  const sites = await db
    .select({ id: _deployDeployments.id })
    .from(_deployDeployments);
  for (const { id } of sites) {
    const run = latestDeployRun(id);
    if (run !== undefined) consider(run);
  }
}

export function stopFollowingMaintenance(): void {
  stop?.();
  stop = null;
}
