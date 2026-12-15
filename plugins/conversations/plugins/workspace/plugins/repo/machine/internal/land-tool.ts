import { z } from "zod";
import { Mcp } from "@plugins/infra/plugins/mcp/server";
import {
  findWorkspaceOfConversation,
  workspaceOfConversation,
} from "@plugins/conversations/plugins/workspace/server";
import { grantOf } from "@plugins/tasks/plugins/orchestration/plugins/mandate/server";
import { pushPolicy } from "@plugins/conversations/plugins/conversation-view/plugins/push-and-exit/plugins/capabilities/core";
import { formatLandAnswer, repoLandIdKind } from "../../core";
import { repoLandsDir } from "../../data-dirs";
import { landPolicyRefusal } from "./land-policy";
import {
  awaitLand,
  finishLand,
  landRunEnded,
  readLandSpec,
  requestLand,
} from "./land-run";

const DESCRIPTION = `Land your work on the repository's main: everything in your checkout (committed or not) becomes ONE commit with this message, rebased onto main, checked with the \`check\` command the repository declares in .equin/project.json (run like run_project_command: under the machine's CPU grants, recorded as a project run), and main is fast-forwarded to it. Files the check writes (e.g. an engine's generated .uid / import files; gitignored ones stay out) are added to that commit: the tree the check verified is the tree that lands, and your checkout is clean afterwards. Your task then reads done.

Nobody reviews it: land only work you consider finished and tested. Never weaken the check to make a land pass.

Refused — nothing lands, your work stays in the checkout — when your push policy is Never, there is no change, the rebase conflicts (resolve it with git, then land again), the check fails (fix it, then land again), or the repository's own checkout is not on a clean main (ask the user). The refusal says which. Lands onto one repository run one at a time.

The land runs on its own: while it is still going (after a few minutes, or at once when equin's backend switches to new code — the land goes on), the call answers with its land id: call again with \`runId\` to keep waiting. Never call land again without it while one runs.`;

/** The conversation's repo workspace, refused (thrown) outside a repo one. */
async function repoWorkspace(conversationId: string) {
  const ws = await workspaceOfConversation(conversationId);
  if (ws.spec.kind !== "repo") {
    throw new Error(
      `Conversation ${conversationId} runs in a ${ws.spec.kind} workspace, not a repo one: land is a repo workspace's.`,
    );
  }
  return { path: ws.path, attemptId: ws.attemptId, project: ws.spec.project };
}

/**
 * The `land` tool, for a conversation in a `repo` workspace only. The land
 * itself — squash, rebase, check, fast-forward, the delivery — is a run of
 * its own (`workspace.repo-land`, `land-run.ts`), a supervised child that
 * outlives the backend; the call only waits on it, and that wait is
 * `Mcp.runTool`'s — bounded, and answered at once with the land id when the
 * backend is swapped out, so a land never holds a switch's drain.
 */
export const landTool = Mcp.runTool({
  name: "land",
  description: DESCRIPTION,
  inputSchema: {
    message: z
      .string()
      .min(1)
      .describe(
        "The commit message: a subject line, a blank line, then what changed and why. Ignored with runId.",
      ),
  },
  async when({ conversationId }) {
    const found = await findWorkspaceOfConversation(conversationId);
    return found.found && found.workspace.spec.kind === "repo";
  },
  async start({ message }, { conversationId }) {
    const ws = await repoWorkspace(conversationId);
    const policyRefusal = landPolicyRefusal(
      await grantOf(pushPolicy, conversationId),
    );
    if (policyRefusal !== null)
      return {
        kind: "answer",
        answer: formatLandAnswer({ kind: "refused", message: policyRefusal }),
      };
    const landId = await requestLand({
      projectId: ws.project,
      checkout: ws.path,
      attemptId: ws.attemptId,
      conversationId,
      message,
    });
    return { kind: "run", runId: landId };
  },
  async resume(runId, { conversationId }) {
    const ws = await repoWorkspace(conversationId);
    if (!repoLandIdKind.is(runId))
      return {
        kind: "answer",
        answer: formatLandAnswer({
          kind: "refused",
          message: `"${runId}" is not a land id.`,
        }),
      };
    const spec = await readLandSpec(runId);
    if (spec === null || spec.checkout !== ws.path)
      return {
        kind: "answer",
        answer: formatLandAnswer({
          kind: "refused",
          message: `no land ${runId} of your checkout.`,
        }),
      };
    return { kind: "run", runId };
  },
  async wait(runId, until) {
    const landId = repoLandIdKind.parse(runId);
    const stands = await awaitLand(
      landId,
      repoLandsDir.file(landId),
      until,
      () => landRunEnded(landId),
    );
    switch (stands.kind) {
      case "running":
        return {
          kind: "running",
          text: `Land ${landId} is still going (its check may be queued for the machine's CPU, or running).`,
        };
      case "crashed":
        return {
          kind: "done",
          answer: formatLandAnswer({
            kind: "crashed",
            landId,
            why: stands.why,
          }),
        };
      case "ended": {
        const o = stands.outcome;
        if (o.kind === "refused")
          return {
            kind: "done",
            answer: formatLandAnswer({ kind: "refused", message: o.reason }),
          };
        await finishLand(landId, o);
        return {
          kind: "done",
          answer: formatLandAnswer({
            kind: "landed",
            projectName: o.projectName,
            sha: o.sha,
            subject: o.subject,
          }),
        };
      }
    }
  },
});
