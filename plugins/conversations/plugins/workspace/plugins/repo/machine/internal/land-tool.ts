import { z } from "zod";
import { Mcp } from "@plugins/infra/plugins/mcp/server";
import {
  findWorkspaceOfConversation,
  workspaceOfConversation,
} from "@plugins/conversations/plugins/workspace/server";
import { recordDelivery } from "@plugins/tasks/plugins/tasks-core/server";
import { grantOf } from "@plugins/tasks/plugins/orchestration/plugins/mandate/server";
import { pushPolicy } from "@plugins/conversations/plugins/conversation-view/plugins/push-and-exit/plugins/capabilities/core";
import { landPolicyRefusal } from "./land-policy";
import { repoLandLocksDir } from "../../data-dirs";
import type { Project } from "@plugins/conversations/plugins/workspace/core";
import {
  awaitProjectRun,
  describeFinishedRun,
  inflightRunsIn,
  projectOf,
  stampLandedSha,
  startProjectRun,
} from "@plugins/conversations/plugins/workspace/plugins/repo/plugins/project-runs/machine";
import { land, type LandCheck } from "./land";

/**
 * A land's check, through the project runner: a run of the project's `check`
 * on the rebased checkout (a host CPU grant, a `project` op, a project run
 * row), waited for to its end — a land is the agent's last act, so its call
 * waits as long as the check does (its answer opened at once, `infra/mcp`).
 */
function runnerCheck(
  project: Project,
  attemptId: string,
  conversationId: string,
): (checkout: string) => Promise<LandCheck> {
  return async (checkout) => {
    const started = await startProjectRun(
      {
        project,
        checkout,
        target: "attempt",
        purpose: "land",
        command: "check",
        attemptId,
        conversationId,
        lane: "background",
      },
      { join: false },
    );
    if (started.kind === "refused")
      return { kind: "refused", reason: started.reason };
    const run = await awaitProjectRun(started.run.id, null);
    if (run.status === "passed") return { kind: "passed", runId: run.id };
    return {
      kind: "refused",
      reason: `The check failed: ${await describeFinishedRun(run)}`,
    };
  };
}

const DESCRIPTION = `Land your work on the repository's main: everything in your checkout (committed or not) becomes ONE commit with this message, rebased onto main, checked with the \`check\` command the repository declares in .equin/project.json (run like run_project_command: under the machine's CPU grants, recorded as a project run), and main is fast-forwarded to it. Files the check writes (e.g. an engine's generated .uid / import files; gitignored ones stay out) are added to that commit: the tree the check verified is the tree that lands, and your checkout is clean afterwards. Your task then reads done.

Nobody reviews it: land only work you consider finished and tested. Never weaken the check to make a land pass.

Refused — nothing lands, your work stays in the checkout — when your push policy is Never, there is no change, the rebase conflicts (resolve it with git, then land again), the check fails (fix it, then land again), or the repository's own checkout is not on a clean main (ask the user). The refusal says which. Lands onto one repository run one at a time.`;

/**
 * The `land` tool, for a conversation in a `repo` workspace only: lands the
 * checkout on its project's `main` (`land.ts`) and records the attempt's
 * delivery (`landed`, with the commit), which completes its task.
 */
export const landTool = Mcp.tool({
  name: "land",
  description: DESCRIPTION,
  inputSchema: {
    message: z
      .string()
      .min(1)
      .describe(
        "The commit message: a subject line, a blank line, then what changed and why.",
      ),
  },
  async when({ conversationId }) {
    const found = await findWorkspaceOfConversation(conversationId);
    return found.found && found.workspace.spec.kind === "repo";
  },
  async handler({ message }, { conversationId }) {
    const ws = await workspaceOfConversation(conversationId);
    if (ws.spec.kind !== "repo") {
      throw new Error(
        `Conversation ${conversationId} runs in a ${ws.spec.kind} workspace, not a repo one: land is a repo workspace's.`,
      );
    }
    const policyRefusal = landPolicyRefusal(
      await grantOf(pushPolicy, conversationId),
    );
    if (policyRefusal !== null)
      return {
        content: [{ type: "text", text: `Refused: ${policyRefusal}` }],
      };
    const project = projectOf(ws.spec.project);
    // A command the agent started (run_project_command answers with a run id
    // and returns) may still run in the checkout: the land rewrites its tree,
    // so it waits that run out first.
    for (const running of await inflightRunsIn(ws.path)) {
      await awaitProjectRun(running.id, null);
    }
    const outcome = await land({
      checkout: ws.path,
      projectPath: project.path,
      message,
      conversationId,
      attemptId: ws.attemptId,
      lockFile: repoLandLocksDir.file(`${project.id}.lock`),
      check: runnerCheck(project, ws.attemptId, conversationId),
    });
    if (outcome.kind === "refused") {
      return {
        content: [{ type: "text", text: `Refused: ${outcome.reason}` }],
      };
    }
    if (outcome.checkRunId !== null)
      await stampLandedSha(outcome.checkRunId, outcome.sha);
    await recordDelivery(conversationId, {
      basis: "landed",
      sha: outcome.sha,
      summary: `Landed ${outcome.sha.slice(0, 12)} on ${project.name}'s main: ${outcome.subject}`,
    });
    return {
      content: [
        {
          type: "text",
          text: `Landed: ${project.name}'s main is now ${outcome.sha} ("${outcome.subject}"), and your task reads done. Write a short summary of what you landed, then end your turn (or call exit_clean when you are finished).`,
        },
      ],
    };
  },
});
