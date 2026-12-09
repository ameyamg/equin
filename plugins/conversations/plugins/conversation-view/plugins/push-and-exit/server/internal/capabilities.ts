import { Mandate } from "@plugins/tasks/plugins/orchestration/plugins/mandate/server";
import { getConfig } from "@plugins/config_v2/server";
import { WORKSPACE_KINDS } from "@plugins/conversations/plugins/workspace/core";
import { workspaceOfConversation } from "@plugins/conversations/plugins/workspace/server";
import {
  exitClean,
  exitWhenPrompt,
  flagRaise,
  mandatePushLine,
  pushExitPromptsConfig,
  pushPolicy,
} from "@plugins/conversations/plugins/conversation-view/plugins/push-and-exit/plugins/capabilities/core";

/** How the conversation's workspace lands its work — the wording its lines take. */
async function landsOf(conversationId: string) {
  const ws = await workspaceOfConversation(conversationId);
  return WORKSPACE_KINDS[ws.spec.kind].lands;
}

/**
 * How each push-and-exit grant reads to the agent. The defaults say nothing
 * in equin's own worktree: pushing only when asked is CLAUDE.md's rule (a
 * registered repository's agent is told it, its CLAUDE.md being foreign), and `exit_clean`'s own
 * description says it closes on request. A line only for a policy that
 * differs — the Mandate is the only channel for a push or a close on the
 * agent's own initiative (pushing is a CLI command, no tool describes it).
 * The words are `pushExitPromptsConfig`'s prompts, as the user saved them,
 * in the wording of how the conversation's workspace lands its work
 * (`./equin push`, the `land` tool, or nothing to push).
 */
export const pushAndExitCapabilities = [
  Mandate.Capability({
    cap: pushPolicy,
    // Which policies get a line is the landing's own (`mandatePushLine`):
    // `land` on request does, `./equin push` on request does not.
    describe: async (policy, { conversationId }) =>
      mandatePushLine(
        getConfig(pushExitPromptsConfig),
        policy,
        await landsOf(conversationId),
      ),
  }),
  Mandate.Capability({
    cap: exitClean,
    describe: async (when, { conversationId }) =>
      when === "on-request"
        ? null
        : exitWhenPrompt(
            getConfig(pushExitPromptsConfig),
            when,
            await landsOf(conversationId),
          ),
  }),
  Mandate.Capability({
    cap: flagRaise,
    describe: () => null,
  }),
];
