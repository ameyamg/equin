import { serveValue } from "@plugins/network/plugins/live/machine";
import { runtimeOfConversationLookup } from "@plugins/tasks/plugins/tasks-core/server";
import { conversationPartialMessage, type PartialMessage } from "../../core";
import { Runtime } from "../../server/internal/runtime";

/** Each watched conversation's streaming message, as its runtime last reported it. */
const held = new Map<string, PartialMessage | null>();

/**
 * `conversations.partial-message`: the text the agent is streaming, held in
 * memory while a page watches (its runtime's `watchPartial`, opened on the
 * first reader and stopped after the last). Throttled to one push per 50 ms:
 * the model writes faster than a reader reads. Declared `patches`, so each
 * push ships what was written since the last one, not the whole message.
 * The runtime row is read once, by `whileSubscribed`, to pick the runtime to
 * watch — through the compiled lookup of THAT conversation's row, so another
 * conversation's write never reaches this tuple (declaring the whole
 * `conversations` table re-ran every watched tuple on every write and shipped
 * an empty patch).
 */
/**
 * Whether the agent is still writing `messageId`: the message held for a
 * watching page is that one and its last block is text or thinking (a
 * `tool_use` block means a tool is about to run or runs). Nothing watched →
 * not known here → false.
 */
export function isWritingMessage(id: string, messageId: string): boolean {
  const message = held.get(id);
  if (!message || message.messageId !== messageId) return false;
  const last = message.blocks.at(-1);
  return last !== undefined && last.kind !== "tool_use";
}

export const partialMessageServed = serveValue(conversationPartialMessage, {
  source: "external",
  changes: "notified",
  throttleMs: 50,
  reads: {
    tables: [],
    lookups: [runtimeOfConversationLookup.read<{ id: string }>((p) => p.id)],
    reason:
      "the conversation's runtime row picks which runtime to watch; the text itself is in memory, pushed by that runtime",
  },
  loader: ({ id }) => held.get(id) ?? null,
  whileSubscribed: async ({ id }, notify) => {
    const found = await runtimeOfConversationLookup.run(id);
    if (!found.found) throw new Error(`Conversation ${id} not found`);
    // Awaited: the runtime answers once it knows what the agent holds, and
    // the first read waits on this start (resource-runtime's
    // `startFirstSubscribe`).
    const stop = await Runtime.get(found.row.runtime).watchPartial(
      id,
      (message) => {
      held.set(id, message);
      notify();
    });
    return () => {
      stop();
      held.delete(id);
    };
  },
});
