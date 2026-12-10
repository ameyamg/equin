import { z } from "zod";
import { Mcp } from "@plugins/infra/plugins/mcp/server";
import {
  findWorkspaceOfConversation,
  workspaceOfConversation,
} from "@plugins/conversations/plugins/workspace/server";
import {
  ProjectCommandNameSchema,
  projectRunIdKind,
  type ProjectRunId,
} from "../../core";
import { describeFinishedRun, logTail } from "./answer";
import { projectOf } from "./project-of";
import { awaitProjectRun, startProjectRun } from "./runs";
import { readRun } from "./job";

/**
 * How long one call waits for its run before answering with the run id.
 *
 * Claude Code's own limit is not the bound: a tool call's answer opens at
 * once (an SSE stream with keep-alives, `infra/mcp`), so the client's
 * first-byte timeout never fires, and its tool-call timeout is far longer.
 * What bounds a call is the backend serving it: a restart cuts every open
 * call. So a run that is still queued for its CPU grant or still running
 * after this answers with its id, and the agent resumes the wait — a run
 * outlives any one call.
 */
const CALL_WAIT_MS = 9 * 60_000;

const DESCRIPTION = `Run a command your repository declares in .equin/project.json (\`check\` by default), the way equin runs it: under the machine's shared CPU grants (it may queue behind other work), recorded as a project run (Debug → Runs) with its log and structured result. Use this instead of running the script yourself.

Answers the verdict — passed / failed / timed-out, the command's structured result (the JSON it wrote to the file its environment names) or its output's tail — or, while the run is still going after a few minutes, its run id: call again with \`runId\` to keep waiting. The same command already running in your checkout is joined, not started twice.`;

/**
 * `run_project_command`, for a conversation in a `repo` workspace only: runs
 * a declared command of its project in its checkout through the project
 * runner, and waits a bounded while for the verdict.
 */
export const runProjectCommandTool = Mcp.tool({
  name: "run_project_command",
  description: DESCRIPTION,
  inputSchema: {
    command: ProjectCommandNameSchema.optional().describe(
      "The declared command to run (default: check). Ignored with runId.",
    ),
    runId: z
      .string()
      .optional()
      .describe(
        "A run this tool answered as still running: wait for it again instead of starting one.",
      ),
  },
  async when({ conversationId }) {
    const found = await findWorkspaceOfConversation(conversationId);
    return found.found && found.workspace.spec.kind === "repo";
  },
  async handler({ command, runId }, { conversationId }) {
    const ws = await workspaceOfConversation(conversationId);
    if (ws.spec.kind !== "repo") {
      throw new Error(
        `Conversation ${conversationId} runs in a ${ws.spec.kind} workspace, not a repo one: run_project_command is a repo workspace's.`,
      );
    }
    const text = (t: string) => ({
      content: [{ type: "text" as const, text: t }],
    });
    let id: ProjectRunId;
    if (runId !== undefined) {
      if (!projectRunIdKind.is(runId))
        return text(`Refused: "${runId}" is not a project run id.`);
      const run = await readRun(runId);
      if (run === null || run.checkout !== ws.path)
        return text(`Refused: no run ${runId} in your checkout.`);
      id = run.id;
    } else {
      const started = await startProjectRun(
        {
          project: projectOf(ws.spec.project),
          checkout: ws.path,
          target: "attempt",
          purpose: "agent",
          command: command ?? "check",
          attemptId: ws.attemptId,
          conversationId,
          lane: "background",
        },
        { join: true },
      );
      if (started.kind === "refused") return text(`Refused: ${started.reason}`);
      id = started.run.id;
    }
    const run = await awaitProjectRun(id, CALL_WAIT_MS);
    if (run.finishedAt === null) {
      return text(
        `Still running: \`${run.command}\` (run ${run.id}, started ${run.startedAt.toISOString()}). Call run_project_command with runId "${run.id}" to keep waiting. Its output so far (tail):\n${await logTail(run)}`,
      );
    }
    return text(await describeFinishedRun(run));
  },
});
