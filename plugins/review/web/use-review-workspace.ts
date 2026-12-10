import { rowOrStale } from "@plugins/network/plugins/live/web";
import { useConversationById } from "@plugins/conversations/web";
import { useAttemptWorkspaceKind } from "@plugins/conversations/plugins/conversation-view/web";
import type { WorkspaceKindState } from "@plugins/conversations/plugins/workspace/core";

/**
 * The kind of the workspace a reviewed conversation runs in, once read. A
 * conversation still loading and one that is gone read the same — the kind
 * unknown — and the review shows no section gated on it either way (the pane
 * says the conversation is gone in its own arm).
 */
export function useReviewWorkspace(conversationId: string): WorkspaceKindState {
  const conversation = rowOrStale(useConversationById(conversationId));
  return useAttemptWorkspaceKind(conversation?.attemptId ?? null);
}
