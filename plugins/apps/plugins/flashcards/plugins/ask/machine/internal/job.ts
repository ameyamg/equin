import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@plugins/database/server";
import {
  ClaudeCliError,
  ClaudeUsageLimitError,
} from "@plugins/infra/plugins/claude-cli/server";
import { defineJob } from "@plugins/infra/plugins/jobs/server";
import { askMessageIdKind, type AskMessageId, type AskReply } from "../../core";
import { ReplyRefusedError, writeReply } from "./reply";
import { _flashcardsAskMessages } from "../../server";

/**
 * One reply of a card's ask thread. Keyed by the reply, one attempt: the
 * user is looking at the thread and asks again (or presses Retry) rather
 * than being retried behind their back, and every end — written, failed,
 * the worker gone — lands on the reply's row for the thread to show.
 */
export const askReplyJob = defineJob({
  name: "flashcards.ask-reply",
  description:
    "Writes the agent's reply to a question the user asked about a flashcard, from the card, how they last answered it and the thread so far.",
  // seconds: one model call bounded by REPLY_TIMEOUT_MS, then one write.
  hold: "seconds",
  input: z.object({ messageId: askMessageIdKind.schema }),
  event: z.never(),
  dedup: { key: (input) => input.messageId },
  maxAttempts: 1,
  run: async ({ input }) => {
    try {
      const reply = await writeReply(input.messageId);
      await setReply(input.messageId, { state: "done", reply, text: null });
    } catch (err) {
      const message = shownFailure(err);
      if (message === null) throw err; // onDead writes it, and it is reported.
      await setReply(input.messageId, {
        state: "failed",
        reply: null,
        text: message,
      });
    }
  },
  onDead: async ({ input, death }) => {
    await setReply(input.messageId, {
      state: "failed",
      reply: null,
      text: `Stopped: ${death.error}`,
    });
  },
});

/**
 * The failure the user is shown in the thread, for the failures that are
 * not a bug here — null for any other (thrown, reported, shown by `onDead`).
 * The usage limit is said at once, not waited out: the user is looking at
 * the thread.
 */
function shownFailure(err: unknown): string | null {
  if (err instanceof ClaudeUsageLimitError)
    return "Claude’s usage limit is reached: ask again once it resets.";
  // A failed model call (a timeout, an unusable answer) is already filed as
  // a report by claude-cli.
  if (err instanceof ClaudeCliError)
    return `The model call failed: ${err.message}`;
  if (err instanceof ReplyRefusedError) return err.message;
  return null;
}

async function setReply(
  id: AskMessageId,
  row: {
    state: "done" | "failed";
    reply: AskReply | null;
    text: string | null;
  },
): Promise<void> {
  await db
    .update(_flashcardsAskMessages)
    .set(row)
    .where(eq(_flashcardsAskMessages.id, id));
}
