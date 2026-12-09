import { ExitClean } from "@plugins/conversations/plugins/conversation-view/plugins/push-and-exit/plugins/exit-precondition/server";
import { findWorkspaceOfConversation } from "@plugins/conversations/plugins/workspace/server";
import { exists } from "@plugins/packages/plugins/timed-fs/core";
import { describeUnlanded, readUnlanded } from "./unlanded";

/**
 * The unlanded-work exit gate: an agent in a `repo` workspace may not close
 * cleanly while its checkout holds work its project's `main` does not — an
 * uncommitted or untracked change, or a commit not landed. Closing would
 * leave it in a checkout the reaper later keeps forever, with nobody
 * working on it. A gone checkout has nothing to lose.
 *
 * No flaw: what a checkout holds is a fact of its disk when the agent
 * closes, written by git and the agent's own edits — no API spelling can
 * keep work from being left there, so the close boundary reads it.
 */
export const unlandedWorkGate = ExitClean.Precondition({
  id: "workspace.repo-unlanded",
  async check(conversationId) {
    const found = await findWorkspaceOfConversation(conversationId);
    if (!found.found || found.workspace.spec.kind !== "repo") return null;
    const { path } = found.workspace;
    if (!(await exists(path))) return null;
    const unlanded = await readUnlanded(path);
    if (unlanded.kind === "none") return null;
    return {
      message: `Your checkout (${path}) holds work not landed on the repository's main:\n${describeUnlanded(unlanded)}\n\nLand it with the land tool, or discard what you do not want (\`git restore\` / \`git clean\`; all of it: \`git reset --hard $(git merge-base HEAD main) && git clean -fd\`), then call exit_clean again.`,
    };
  },
});
