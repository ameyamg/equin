import { useCallback, useSyncExternalStore } from "react";

/**
 * Which `Conversation.PromptTakeover` contribution draws in the place of a
 * conversation's prompt box now, by conversation id: page state only, never
 * stored. The prompt stays mounted (hidden) under a takeover, so its draft,
 * its `<go>` sends and the composer the transcript quotes into keep working;
 * releasing it shows it as it was.
 */
const holders = new Map<string, string>();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

/** Draw takeover `by` in place of conversation `conversationId`'s prompt. */
export function takeOverPrompt(conversationId: string, by: string): void {
  if (holders.get(conversationId) === by) return;
  holders.set(conversationId, by);
  emit();
}

/**
 * Give conversation `conversationId`'s prompt back — only if `by` holds it,
 * so a takeover never releases another's.
 */
export function releasePrompt(conversationId: string, by: string): void {
  if (holders.get(conversationId) !== by) return;
  holders.delete(conversationId);
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The id of the takeover drawn in place of the prompt, or null for the prompt itself. */
export function usePromptHolder(conversationId: string): string | null {
  const read = useCallback(
    () => holders.get(conversationId) ?? null,
    [conversationId],
  );
  return useSyncExternalStore(subscribe, read, read);
}
