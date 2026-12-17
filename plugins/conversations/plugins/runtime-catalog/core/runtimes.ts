import { z } from "zod";

/**
 * The runtimes a conversation can run on — a closed list both halves need (the
 * runtime registry's ids, a conversation row's `runtime`):
 *
 * - `sdk` — one Agent SDK process per conversation, driven over a socket
 *   (conversations/runtime-sdk), a detached process.
 *
 * `streamsReplies`: the runtime reports the message its agent is writing as it
 * is written (`conversations.partial-message`, its `watchPartial`). One that
 * does not reports null throughout, so a reader that needs the text as it
 * streams (voice mode reading replies aloud) says it cannot, instead of
 * waiting on a value that never comes.
 */
export const CONVERSATION_RUNTIMES = {
  sdk: {
    label: "Agent SDK",
    description:
      "A headless Claude Code session through the Agent SDK, driven over a socket.",
    streamsReplies: true,
  },
} as const;

export type ConversationRuntimeId = keyof typeof CONVERSATION_RUNTIMES;

/** What a new conversation runs on unless its launch names a runtime. */
export const DEFAULT_CONVERSATION_RUNTIME: ConversationRuntimeId = "sdk";

/**
 * Whether a conversation row's `runtime` streams its agent's replies as they
 * are written. A runtime id this page does not know (a newer server's) is
 * refused, never guessed.
 */
export function runtimeStreamsReplies(runtime: string): boolean {
  const known = ConversationRuntimeIdSchema.safeParse(runtime);
  if (!known.success)
    throw new Error(
      `[runtime-catalog] unknown conversation runtime "${runtime}"`,
    );
  const entry: { streamsReplies: boolean } = CONVERSATION_RUNTIMES[known.data];
  return entry.streamsReplies;
}

export const CONVERSATION_RUNTIME_IDS = Object.keys(
  CONVERSATION_RUNTIMES,
) as ConversationRuntimeId[];

export const ConversationRuntimeIdSchema = z.enum(
  CONVERSATION_RUNTIME_IDS as [
    ConversationRuntimeId,
    ...ConversationRuntimeId[],
  ],
);
