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
import { land } from "./land";
import { projectOf } from "./project-of";

const DESCRIPTION = `Land your work on the repository's main: everything in your checkout (committed or not) becomes ONE commit with this message, rebased onto main, checked with the repository's declared check (.equin/project.json), and main is fast-forwarded to it. Files the check writes (e.g. an engine's generated .uid / import files; gitignored ones stay out) are added to that commit: the tree the check verified is the tree that lands, and your checkout is clean afterwards. Your task then reads done.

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
    const outcome = await land({
      checkout: ws.path,
      projectPath: project.path,
      message,
      conversationId,
      attemptId: ws.attemptId,
      lockFile: repoLandLocksDir.file(`${project.id}.lock`),
    });
    if (outcome.kind === "refused") {
      return {
        content: [{ type: "text", text: `Refused: ${outcome.reason}` }],
      };
    }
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
