import { readFile } from "@plugins/packages/plugins/timed-fs/core";
import { describeProjectRunResult, type ProjectRun } from "../../core";

/** The most of a run's log an answer quotes (its tail). */
const LOG_TAIL_CHARS = 6_000;

/** The tail of a run's log, or why there is none. */
export async function logTail(run: ProjectRun): Promise<string> {
  let text: string;
  try {
    text = await readFile(run.logPath, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT")
      return "(no output: the command has not started yet)";
    throw err;
  }
  const t = text.trim();
  if (t === "") return "(no output)";
  return t.length > LOG_TAIL_CHARS ? `…${t.slice(-LOG_TAIL_CHARS)}` : t;
}

/**
 * A finished run, in words an agent acts on: the verdict, then its structured
 * result when the command wrote one, else its log's tail (a failure's
 * diagnosis lives at the end of a log).
 */
export async function describeFinishedRun(run: ProjectRun): Promise<string> {
  const head = `\`${run.command}\` (${run.commandLine}) ${run.status}${run.exitCode === null ? "" : ` (exit ${run.exitCode})`} — run ${run.id}, log ${run.logPath}.`;
  if (run.result !== null)
    return `${head}\n\n${describeProjectRunResult(run.result)}${run.status === "passed" ? "" : `\n\nIts output (tail):\n${await logTail(run)}`}`;
  const why = run.message === null ? "" : `\n${run.message}`;
  return `${head}${why}\n\nIts output (tail):\n${await logTail(run)}`;
}
