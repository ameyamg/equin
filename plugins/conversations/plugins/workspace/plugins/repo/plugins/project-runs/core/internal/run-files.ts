import { z } from "zod";

/**
 * The files of one run's directory (`project-runs/<runId>/`), named once:
 * the backend writes `spec`, the runner writes `log` and `outcome`, the
 * command MAY write `result`.
 */
export const RUN_FILES = {
  spec: "run.json",
  log: "log",
  result: "result.json",
  outcome: "outcome.json",
} as const;

/**
 * What the backend hands `./equin project-exec <runId>`: everything the run
 * needs, written to `<run dir>/spec.json` before the job starts it. The CLI
 * reads nothing else — no database, no config — so the command runs exactly
 * as the backend resolved it, from equin's own checkout.
 */
export const ProjectRunSpecSchema = z.strictObject({
  v: z.literal(1),
  runId: z.string().min(1),
  projectId: z.string().min(1),
  command: z.string().min(1),
  /** Executed directly — no shell — from `cwd`. */
  argv: z.array(z.string().min(1)).min(1),
  /** The checkout the command runs in (absolute). */
  cwd: z.string().min(1),
  /** The op-marker slug (`repo-<project>-<attempt|main>`), a namespace. */
  opSlug: z.string().min(1),
  /** The branch the op record carries (the checkout's). */
  branch: z.string().min(1),
  lane: z.enum(["interactive", "background"]),
  priority: z.enum(["normal", "low"]),
  /** Host CPU units to ask for. */
  units: z.number().int().positive(),
  timeoutMs: z.number().int().positive(),
  /** The command's stdout + stderr. */
  logPath: z.string().min(1),
  /** `$EQUIN_RESULT`: where the command MAY write its structured result. */
  resultPath: z.string().min(1),
  /** Where the runner writes {@link ProjectRunOutcomeFileSchema}. */
  outcomePath: z.string().min(1),
});
export type ProjectRunSpec = z.infer<typeof ProjectRunSpecSchema>;

/**
 * What `./equin project-exec` writes once the command ended — read by the
 * job's `onEnded`, which closes the run's row. Absent when the runner itself
 * died first: the row then reads `crashed`.
 */
export const ProjectRunOutcomeFileSchema = z.strictObject({
  v: z.literal(1),
  opId: z.string().min(1),
  /** The command's exit code; null when it was killed by a signal. */
  exitCode: z.number().int().nullable(),
  signal: z.string().nullable(),
  timedOut: z.boolean(),
  /** Why the command could not be started (it never ran); null when it ran. */
  spawnError: z.string().nullable(),
  /** When the command itself started and ended (ISO): after the host grant. */
  startedAt: z.string(),
  finishedAt: z.string(),
});
export type ProjectRunOutcomeFile = z.infer<typeof ProjectRunOutcomeFileSchema>;
