import type { ProjectRun } from "./records";
import { FAILING_STATUSES, type ProjectRunFailedPayload } from "./report";

function isFailing(
  status: ProjectRun["status"],
): status is ProjectRunFailedPayload["status"] {
  return (FAILING_STATUSES as readonly string[]).includes(status);
}

/**
 * The failures standing now, from each (project, command)'s LATEST finished
 * run on its project's main (canceled runs left out: no verdict): one payload
 * per pair whose latest run did not pass, for a project still registered.
 * Pure — the caller reads the runs and the registry.
 */
export function standingFailures(
  latestMainRuns: readonly ProjectRun[],
  registered: ReadonlySet<string>,
): ProjectRunFailedPayload[] {
  const out: ProjectRunFailedPayload[] = [];
  for (const run of latestMainRuns) {
    if (run.target !== "main" || run.finishedAt === null) continue;
    if (!registered.has(run.projectId)) continue;
    const status = run.status;
    if (!isFailing(status)) continue;
    out.push({
      projectId: run.projectId,
      command: run.command,
      commandLine: run.commandLine,
      runId: run.id,
      status,
      exitCode: run.exitCode,
      message: run.message,
      result: run.result,
      checkout: run.checkout,
      headSha: run.headSha,
      logPath: run.logPath,
    });
  }
  return out;
}
