import { z } from "zod";
import { describeProjectRunResult, ProjectRunResultSchema } from "./run-result";
import { projectRunIdKind } from "./id-kind";

/**
 * The report kind string, spelled once: the server registers its `ReportKind`
 * under it, the web its `Reports.KindView`, the machine files under it.
 */
export const PROJECT_RUN_FAILED_KIND = "project-run-failed";

/**
 * The supervisor event stream a project's failures go to — addressed: each
 * event names the project's own role.
 */
export const PROJECT_RUNS_STREAM = "project-runs";

/** The statuses of a run on a project's main that make it failing. */
export const FAILING_STATUSES = ["failed", "timed-out", "crashed"] as const;

/**
 * A declared command of a registered project failing on the project's own
 * main checkout: the run that made it so. A standing condition — reported
 * while the command's latest finished run on main does not pass, closed by
 * the next run that passes — so the row names the run that first failed.
 */
export const ProjectRunFailedPayloadSchema = z.object({
  projectId: z.string(),
  command: z.string(),
  commandLine: z.string(),
  runId: projectRunIdKind.schema,
  status: z.enum(FAILING_STATUSES),
  exitCode: z.number().int().nullable(),
  /** Why it did not pass: the result's summary, a timeout, a crash. */
  message: z.string().nullable(),
  /** What the command wrote to `$EQUIN_RESULT`, when it wrote one. */
  result: ProjectRunResultSchema.nullable(),
  checkout: z.string(),
  headSha: z.string(),
  logPath: z.string(),
});
export type ProjectRunFailedPayload = z.infer<
  typeof ProjectRunFailedPayloadSchema
>;

/** One row per (project, command): the condition, not the run. */
export function projectRunFailedFingerprint(
  d: ProjectRunFailedPayload,
): string {
  return `${PROJECT_RUN_FAILED_KIND}:${d.projectId}:${d.command}`;
}

const VERB: Record<ProjectRunFailedPayload["status"], string> = {
  failed: "fails",
  "timed-out": "times out",
  crashed: "could not run",
};

/** "game · check fails on main: gdUnit4: 3 tests failed". */
export function projectRunFailedMessage(d: ProjectRunFailedPayload): string {
  const why = d.result?.summary ?? d.message;
  return `${d.projectId} · ${d.command} ${VERB[d.status]} on main${why ? `: ${why.split("\n", 1)[0]}` : ""}`;
}

/**
 * The task a project's failure files: what failed, the command's own result
 * (else where its output is), and that the fix lives in the project's
 * repository.
 */
export function renderProjectRunFailedTask(
  row: { count: number; firstSeenAt: Date; lastSeenAt: Date },
  d: ProjectRunFailedPayload,
): { title: string; description: string } {
  const lines = [
    `The \`${d.command}\` command of the registered project \`${d.projectId}\` ${VERB[d.status]} on its main checkout (\`${d.checkout}\`, commit \`${d.headSha.slice(0, 9)}\`): run \`${d.runId}\`, ${d.status}${d.exitCode === null ? "" : ` (exit ${d.exitCode})`}.`,
    "",
    `**Command:** \`${d.commandLine}\``,
    "",
  ];
  if (d.result !== null) {
    lines.push(
      "**Its result:**",
      "",
      "```",
      describeProjectRunResult(d.result),
      "```",
      "",
    );
  } else if (d.message !== null) {
    lines.push("**Why:**", "", "```", d.message, "```", "");
  }
  lines.push(
    `**Its output:** \`${d.logPath}\` (the run dir beside it holds run.json — what ran — outcome.json and result.json).`,
    "",
    "**What to do:** fix it in the project's repository (a task in its workspace — its own background supervisor's work), then run the command on main again (Debug → Runs, the run's Run again): a passing run closes this report.",
    "",
    `**Occurrences:** ${row.count}`,
    `**First seen:** ${row.firstSeenAt.toISOString()}`,
    `**Last seen:** ${row.lastSeenAt.toISOString()}`,
  );
  return {
    title: `[project-run-failed] ${projectRunFailedMessage(d)}`,
    description: lines.join("\n"),
  };
}
