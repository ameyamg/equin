import { z } from "zod";
import { Mcp } from "@plugins/infra/plugins/mcp/server";
import {
  assertChoiceLaunchable,
  ModelChoiceSchema,
} from "@plugins/conversations/plugins/model-provider/core";
import { getModelCatalog } from "@plugins/conversations/plugins/model-provider/plugins/catalog/server";
import { requestCleanExit } from "@plugins/conversations/plugins/conversation-view/plugins/push-and-exit/server";
import {
  conversationMandate,
  granted,
} from "@plugins/tasks/plugins/orchestration/plugins/mandate/server";
import { sessionHandoff } from "@plugins/conversations/plugins/conversation-view/plugins/push-and-exit/plugins/capabilities/core";
import {
  claimOf,
  continuedMandateOf,
  recordHandoff,
} from "@plugins/tasks/plugins/orchestration/plugins/handoff/server";

function text(t: string) {
  return { content: [{ type: "text" as const, text: t }] };
}

export const handoffTool = Mcp.tool({
  name: "handoff",
  when: granted(sessionHandoff),
  description: `Hand your work over to a new task and close this conversation — like \`exit_clean\`, but the work carries on in a fresh context. Use it when this conversation has grown long (its context is full of finished work) and there is still work to watch. Unlike \`compact_context\` (a summary, in this same conversation), the next one starts empty, with its system prompt rebuilt, and knows only what you write.

Once this turn ends, this conversation closes, your task settles, and its successor launches: a new task with your task's prompt then your \`handoff\` (on a background supervisor's session, the role's next session, with the role's prompt). Your open decisions move to it, so the user's answers reach it. Its task tree starts empty: your tasks stay in your tree unless you pass \`move_open_tasks: true\` — only when the user asked for it.

Write \`handoff\` for a reader who knows the task but none of this conversation: what is in flight and why, what you are waiting on, decisions taken and their reasons, what to do next. Never restate the task's or the role's prompt.

Refused — nothing changes, the conversation stays open — while something must be settled before an exit (as for \`exit_clean\`, except decisions waiting on the user, which carry over); the refusal says what to do, then call it again.`,
  inputSchema: {
    handoff: z
      .string()
      .trim()
      .min(1)
      .describe("What the next task's agent needs to know, as markdown."),
    move_open_tasks: z
      .boolean()
      .optional()
      .describe(
        "Move your task's open child tasks under the new task. Only when the user asked for it; absent = false (the new task's tree starts empty).",
      ),
    model: ModelChoiceSchema.optional().describe(
      "The model the next task launches with; absent = the default.",
    ),
  },
  async handler(args, { conversationId }) {
    if (args.model !== undefined)
      assertChoiceLaunchable(args.model, getModelCatalog());
    const mandate = await conversationMandate(conversationId);
    if (mandate.kind === "none" || mandate.at !== "root")
      throw new Error(
        `Conversation ${conversationId} does not run its mandate's root task: only that conversation hands off.`,
      );
    const fromTaskId = mandate.rootTaskId;
    // Checked now, not at launch: a task nothing can continue is refused
    // before the conversation closes.
    if ((await claimOf(fromTaskId)) === null)
      await continuedMandateOf(fromTaskId);
    const refusals = await requestCleanExit(conversationId, {
      // What this conversation holds goes to its successor.
      handedOver: true,
      beforeClose: () =>
        recordHandoff({
          fromTaskId,
          fromConversationId: conversationId,
          handoff: args.handoff,
          moveOpenTasks: args.move_open_tasks ?? false,
          model: args.model ?? null,
        }),
    });
    if (refusals.length > 0)
      return text(
        `Refused: settle this first, then call handoff again.\n\n${refusals.join("\n\n")}`,
      );
    return text(
      "Handed off: this conversation closes once this turn ends, your task settles, and the next task launches then with your handoff. End your turn now.",
    );
  },
});
