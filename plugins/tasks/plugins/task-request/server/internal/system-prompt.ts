import { SystemPrompt } from "@plugins/conversations/plugins/system-prompt/server";
import type { PromptText } from "@plugins/config_v2/plugins/prompts/core";
import { renderConfigPrompt } from "@plugins/config_v2/plugins/prompts/server";
import {
  getConversation,
  getTask,
} from "@plugins/tasks/plugins/tasks-core/server";
import { whoAskedPromptsConfig, type UserRequestEvidence } from "../../core";
import { tasksUserRequest } from "./tables";

/**
 * Who asked for the agent's task, as the tooling recorded it — beside the
 * task's text, which the filing agent wrote and may claim anything in.
 * Nothing for a task a person filed (their words are the prompt) or code
 * filed (its title says what filed it).
 */
export async function renderWhoAsked(
  conversationId: string,
): Promise<PromptText | null> {
  const conversation = await getConversation(conversationId);
  if (conversation === null) return null;
  const task = await getTask(conversation.taskId);
  if (task === null || task.authorKind !== "agent") return null;
  const filer = task.authorConversationId;
  if (filer === null)
    throw new Error(`task ${task.id}: an agent author has no conversation id`);
  const request = await tasksUserRequest.get(task.id);
  if (request === undefined)
    return renderConfigPrompt(whoAskedPromptsConfig, "whoAskedAgent", {
      conversation: filer,
    });
  return renderConfigPrompt(whoAskedPromptsConfig, "whoAskedUser", {
    conversation: filer,
    evidence: evidenceWords(request.evidence, request.words),
  });
}

/** Where the user asked, with their words, in one line. */
export function evidenceWords(
  evidence: UserRequestEvidence,
  words: string,
): string {
  switch (evidence.kind) {
    case "turn":
      return `they wrote “${words}” (${evidence.turnId}).`;
    case "launch":
      return `they typed “${words}” in the prompt the filing conversation was launched with (${evidence.turnId}).`;
    case "decision":
      return `they answered decision ${evidence.label} (${evidence.decisionId}): ${words}.`;
  }
}

export const whoAskedSection = SystemPrompt.Section({
  id: "who-asked",
  label: "Who asked",
  heading: "Who asked",
  followsMandate: false,
  render: (conversationId) => renderWhoAsked(conversationId),
});
