import { Mcp } from "@plugins/infra/plugins/mcp/server";
import {
  findWorkspaceOfConversation,
  workspaceOfConversation,
} from "@plugins/conversations/plugins/workspace/server";
import {
  formatProjectCommandAnswer,
  ProjectCommandNameSchema,
  projectRunIdKind,
} from "../../core";
import { describeFinishedRun, logTail } from "./answer";
import { projectOf } from "./project-of";
import { awaitProjectRun, startProjectRun } from "./runs";
import { readRun } from "./job";

const DESCRIPTION = `Run a command your repository declares in .equin/project.json (\`check\` by default), the way equin runs it: under the machine's shared CPU grants (it may queue behind other work), recorded as a project run (Debug → Runs) with its log and structured result. Use this instead of running the script yourself.

Answers the verdict — passed / failed / timed-out, the command's structured result (the JSON it wrote to the file its environment names) or its output's tail — or, while the run is still going (after a few minutes, or at once when equin's backend switches to new code — the run goes on), its run id: call again with \`runId\` to keep waiting. The same command already running in your checkout is joined, not started twice.`;

/** The checkout's workspace, refused (as a thrown error) outside a repo one. */
async function repoWorkspace(conversationId: string) {
  const ws = await workspaceOfConversation(conversationId);
  if (ws.spec.kind !== "repo") {
    throw new Error(
      `Conversation ${conversationId} runs in a ${ws.spec.kind} workspace, not a repo one: run_project_command is a repo workspace's.`,
    );
  }
  return { path: ws.path, attemptId: ws.attemptId, project: ws.spec.project };
}

/**
 * `run_project_command`, for a conversation in a `repo` workspace only: runs
 * a declared command of its project in its checkout through the project
 * runner. The run is a supervised job (it outlives any backend); the call
 * only waits on it, and that wait is `Mcp.runTool`'s — bounded, and answered
 * at once with the run id when the backend is swapped out.
 */
export const runProjectCommandTool = Mcp.runTool({
  name: "run_project_command",
  description: DESCRIPTION,
  inputSchema: {
    command: ProjectCommandNameSchema.optional().describe(
      "The declared command to run (default: check). Ignored with runId.",
    ),
  },
  async when({ conversationId }) {
    const found = await findWorkspaceOfConversation(conversationId);
    return found.found && found.workspace.spec.kind === "repo";
  },
  async start({ command }, { conversationId }) {
    const ws = await repoWorkspace(conversationId);
    const started = await startProjectRun(
      {
        project: projectOf(ws.project),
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
    if (started.kind === "refused")
      return {
        kind: "answer",
        answer: formatProjectCommandAnswer({
          kind: "refused",
          message: started.reason,
        }),
      };
    return { kind: "run", runId: started.run.id };
  },
  async resume(runId, { conversationId }) {
    const ws = await repoWorkspace(conversationId);
    if (!projectRunIdKind.is(runId))
      return {
        kind: "answer",
        answer: formatProjectCommandAnswer({
          kind: "refused",
          message: `"${runId}" is not a project run id.`,
        }),
      };
    const run = await readRun(runId);
    if (run === null || run.checkout !== ws.path)
      return {
        kind: "answer",
        answer: formatProjectCommandAnswer({
          kind: "refused",
          message: `no run ${runId} in your checkout.`,
        }),
      };
    return { kind: "run", runId: run.id };
  },
  async wait(runId, until) {
    if (!projectRunIdKind.is(runId))
      throw new Error(`"${runId}" is not a project run id`);
    const run = await awaitProjectRun(runId, until);
    if (run.finishedAt !== null)
      return { kind: "done", answer: await describeFinishedRun(run) };
    return {
      kind: "running",
      text: `\`${run.command}\` started ${run.startedAt.toISOString()}. Its output so far (tail):\n${await logTail(run)}`,
    };
  },
});
