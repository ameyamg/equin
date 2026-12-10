import {
  readRunStillRunning,
  type RunStillRunning,
} from "@plugins/infra/plugins/mcp/core";
import { PROJECT_RUN_STATUSES, type ProjectRunStatus } from "./records";

/** What a finished run said besides its output. */
export interface ProjectCommandDetail {
  kind: "result" | "message";
  text: string;
}

/**
 * The text of `run_project_command`'s answer, written by its tool (and by
 * `land`, which quotes a failed check the same way) and read back by the
 * transcript viewer, from this one place so the two cannot drift. A text the
 * reader does not recognise stays text. "Still running" is every run tool's
 * answer (`infra/mcp`'s `readRunStillRunning`).
 */
export type ProjectCommandAnswer =
  /** The run finished: its verdict, then what it said. */
  | {
      kind: "finished";
      command: string;
      commandLine: string;
      status: ProjectRunStatus;
      exitCode: number | null;
      runId: string;
      logPath: string;
      /**
       * What the run said besides its output: its structured result (a
       * paragraph of its own) or why it did not pass (`message`, on the next
       * line); null when neither.
       */
      detail: ProjectCommandDetail | null;
      /** The tail of its log, when the answer quotes it. */
      output: string | null;
    }
  /** Refused before any run started; `message` says why. */
  | { kind: "refused"; message: string };

export type ReadProjectCommandAnswer =
  ProjectCommandAnswer | RunStillRunning | { kind: "text"; text: string };

const OUTPUT_HEAD = "Its output (tail):\n";

export function formatProjectCommandAnswer(
  answer: ProjectCommandAnswer,
): string {
  if (answer.kind === "refused") return `Refused: ${answer.message}`;
  const exit = answer.exitCode === null ? "" : ` (exit ${answer.exitCode})`;
  const head = `\`${answer.command}\` (${answer.commandLine}) ${answer.status}${exit} — run ${answer.runId}, log ${answer.logPath}.`;
  const detail =
    answer.detail === null
      ? ""
      : answer.detail.kind === "result"
        ? `\n\n${answer.detail.text}`
        : `\n${answer.detail.text}`;
  const output =
    answer.output === null ? "" : `\n\n${OUTPUT_HEAD}${answer.output}`;
  return `${head}${detail}${output}`;
}

const HEAD = new RegExp(
  `^\`([^\`]+)\` \\((.*)\\) (${PROJECT_RUN_STATUSES.join("|")})(?: \\(exit (-?\\d+)\\))? — run (\\S+), log (.+)\\.$`,
);

export function readProjectCommandAnswer(
  text: string,
): ReadProjectCommandAnswer {
  const still = readRunStillRunning(text);
  if (still !== null) return still;
  if (text.startsWith("Refused: "))
    return { kind: "refused", message: text.slice("Refused: ".length) };
  const nl = text.indexOf("\n");
  const first = nl === -1 ? text : text.slice(0, nl);
  const head = HEAD.exec(first);
  if (!head) return { kind: "text", text };
  let rest = nl === -1 ? "" : text.slice(nl);
  let output: string | null = null;
  const at = rest.indexOf(`\n\n${OUTPUT_HEAD}`);
  if (at !== -1) {
    output = rest.slice(at + 2 + OUTPUT_HEAD.length);
    rest = rest.slice(0, at);
  }
  const detail: ProjectCommandDetail | null =
    rest === ""
      ? null
      : rest.startsWith("\n\n")
        ? { kind: "result", text: rest.slice(2) }
        : { kind: "message", text: rest.slice(1) };
  return {
    kind: "finished",
    command: head[1]!,
    commandLine: head[2]!,
    status: head[3] as ProjectRunStatus,
    exitCode: head[4] === undefined ? null : Number(head[4]),
    runId: head[5]!,
    logPath: head[6]!,
    detail,
    output,
  };
}
