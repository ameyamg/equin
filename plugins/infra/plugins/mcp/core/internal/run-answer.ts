/**
 * The text of a run tool's (`Mcp.runTool`) "still running" answer, written by
 * the framework's wait and read back by the transcript viewer, from this one
 * place so the two cannot drift. Every run tool answers it the same way, so a
 * card reads it once for all of them; the tool's own outcomes (done, refused)
 * are its own answers, read by its own reader.
 */
export interface RunStillRunning {
  kind: "still-running";
  /** The tool that answered (the name the agent calls it by, unprefixed). */
  toolName: string;
  /** The run the agent waits on again with `runId`. */
  runId: string;
  /**
   * Why the call answered before the run ended: its wait's bound
   * (`waitedMinutes` of awake time), or the backend was switched out.
   */
  why: { kind: "bound"; waitedMinutes: number } | { kind: "retired" };
  /** Where the run stands, in the tool's words (its `wait`'s `running` text). */
  standing: string;
}

/** The parameter a run tool's agent passes to wait on a run again. */
export const RUN_TOOL_RESUME_PARAM = "runId";

export function formatRunStillRunning(
  a: Omit<RunStillRunning, "kind">,
): string {
  const head =
    a.why.kind === "retired"
      ? `Still running: run ${a.runId}. equin's backend is switching to new code, so this call answers now — the run itself goes on.`
      : `Still running: run ${a.runId}, after ${a.why.waitedMinutes} minutes of waiting.`;
  return `${head} Call ${a.toolName} with ${RUN_TOOL_RESUME_PARAM} "${a.runId}" to keep waiting (it is not started again).\n\n${a.standing}`;
}

const STILL_RUNNING =
  /^Still running: run (\S+?)(?:\. equin's backend is switching to new code, so this call answers now — the run itself goes on\.|, after (\d+) minutes of waiting\.) Call (\S+) with runId "[^"]*" to keep waiting \(it is not started again\)\.(?:\n\n([\s\S]*))?$/;

/** A run tool's answer as "still running", or `null` when it is another answer. */
export function readRunStillRunning(text: string): RunStillRunning | null {
  const m = STILL_RUNNING.exec(text);
  if (!m) return null;
  return {
    kind: "still-running",
    runId: m[1]!,
    why:
      m[2] === undefined
        ? { kind: "retired" }
        : { kind: "bound", waitedMinutes: Number(m[2]) },
    toolName: m[3]!,
    standing: m[4] ?? "",
  };
}
