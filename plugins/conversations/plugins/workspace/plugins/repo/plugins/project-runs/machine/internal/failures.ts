import { and, desc, eq, isNotNull, ne } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { getConfig } from "@plugins/config_v2/server";
import {
  projectsConfig,
  registeredProjects,
} from "@plugins/conversations/plugins/workspace/core";
import { syncStandingReports } from "@plugins/reports/plugins/engine/server";
import { reportIdKind } from "@plugins/reports/core";
import { roleWithWorkspace } from "@plugins/tasks/plugins/background-supervisors/core";
import { listBackgroundSupervisors } from "@plugins/tasks/plugins/background-supervisors/server";
import { publishSupervisorEvent } from "@plugins/tasks/plugins/background-supervisors/plugins/events/machine";
import { createKeyedMutex } from "@plugins/packages/plugins/keyed-mutex/core";
import { _projectRuns } from "../../server";
import {
  PROJECT_RUN_FAILED_KIND,
  PROJECT_RUNS_STREAM,
  projectRunFailedFingerprint,
  projectRunFailedMessage,
  standingFailures,
} from "../../core";

/** Each (project, command)'s latest finished run on its main, canceled left out. */
async function latestMainRuns() {
  return db
    .selectDistinctOn([_projectRuns.projectId, _projectRuns.command])
    .from(_projectRuns)
    .where(
      and(
        eq(_projectRuns.target, "main"),
        isNotNull(_projectRuns.finishedAt),
        ne(_projectRuns.status, "canceled"),
      ),
    )
    .orderBy(
      _projectRuns.projectId,
      _projectRuns.command,
      desc(_projectRuns.finishedAt),
    );
}

/** The project's role: the one whose workspace is its repository. */
async function roleOfProject(projectId: string): Promise<string | null> {
  const role = roleWithWorkspace(
    await listBackgroundSupervisors(),
    (ws) => ws.kind === "repo" && ws.project === projectId,
  );
  return role?.id ?? null;
}

/** One sync at a time: two runs closing at once must not both file. */
const syncs = createKeyedMutex("project-runs.failures");

/**
 * Bring the `project-run-failed` reports in line with the runs on the
 * projects' mains: a (project, command) whose latest finished main run did
 * not pass stands as one report (filed when it starts failing, not again
 * while it keeps failing), and one whose latest run passed — or whose project
 * is no longer registered — is cleared (its report closed when nobody took it
 * up). Run after every main run closes.
 *
 * A newly filed report is sent to its project's role on the addressed
 * `project-runs` stream; a project with no role keeps it in Reports only.
 */
export async function syncProjectFailures(): Promise<void> {
  await syncs.run("all", async () => {
    const registered = new Set(
      registeredProjects(getConfig(projectsConfig).projects).map((p) => p.id),
    );
    const failures = standingFailures(await latestMainRuns(), registered);
    const synced = await syncStandingReports(
      PROJECT_RUN_FAILED_KIND,
      failures.map((data) => ({
        kind: PROJECT_RUN_FAILED_KIND,
        source: "server-project-runs",
        message: projectRunFailedMessage(data),
        data,
      })),
    );
    for (const filed of synced.filed) {
      if (filed.result.outcome !== "recorded") continue;
      const reportId = reportIdKind.key(filed.result.reportId);
      const data = failures.find(
        (f) => projectRunFailedFingerprint(f) === filed.fingerprint,
      );
      if (data === undefined)
        throw new Error(
          `project-runs: synced fingerprint ${filed.fingerprint} names no failure it was handed`,
        );
      const to = await roleOfProject(data.projectId);
      if (to === null) continue;
      await publishSupervisorEvent({
        stream: PROJECT_RUNS_STREAM,
        to,
        key: reportId,
        kind: PROJECT_RUN_FAILED_KIND,
        title: projectRunFailedMessage(data),
        ref: reportId,
        waited: false,
      });
    }
  });
}
