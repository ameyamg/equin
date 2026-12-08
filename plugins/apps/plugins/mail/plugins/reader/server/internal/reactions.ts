import type { ReaderReaction } from "../../core";
import type { SourceMessage } from "./message";

/** A message the reader lists, with the reactions folded onto it. */
export type FoldedMessage = {
  message: SourceMessage;
  reactions: ReaderReaction[];
};

/**
 * The thread's messages as the reader lists them: each reaction message
 * (`reaction` set) that replies to an ordinary message of the thread is
 * folded onto that message (oldest first) and not listed itself. A reaction
 * whose message is not in the thread stays listed as the message its
 * fallback bodies are ("X reacted via Gmail"), never dropped.
 */
export function foldReactions(
  messages: readonly SourceMessage[],
): FoldedMessage[] {
  const listed = messages.map((message): FoldedMessage => ({
    message,
    reactions: [],
  }));
  const target = new Map<string, FoldedMessage>();
  for (const f of listed) {
    const id = f.message.rfc822MessageId;
    if (f.message.reaction === null && id !== null && !target.has(id)) {
      target.set(id, f);
    }
  }
  return listed.filter((f) => {
    const { reaction, inReplyTo, from, date } = f.message;
    if (reaction === null || inReplyTo === null) return true;
    const to = target.get(inReplyTo);
    if (to === undefined) return true;
    if (date === null) {
      throw new Error(
        `mail reader: reaction message ${f.message.id} of a thread has no date`,
      );
    }
    to.reactions.push({
      emoji: reaction.emoji,
      from,
      date: date.toISOString(),
    });
    return false;
  });
}
