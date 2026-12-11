import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { IdKinds } from "@plugins/ids/server";
import { askCardEndpoint, askMessageIdKind, retryReplyEndpoint } from "../core";
import { handleAskCard, handleRetryReply } from "./internal/handlers";
import { askReplyJob } from "./internal/job";
import { askMessagesServed } from "./internal/resources";

export { _flashcardsAskMessages } from "./internal/tables";

export default {
  description:
    "Ask an agent about a card, the record: flashcards_ask_messages (a card's threads — one per turn of the card in a round, so answering the card ends its thread — each question and the agent's reply: pending, done, or failed with why), served live per card as flashcards.ask-messages; POST /api/flashcards/rounds/:roundId/ask stores the question and a pending reply and enqueues flashcards.ask-reply — one Sonnet call given the card as its kind tells it (both sides), how the user last answered it and the thread's last exchanges, made to answer paragraphs, bullets and the kind's own rows — and POST /api/flashcards/ask/:messageId/retry writes a failed reply again. A failure, the Claude usage limit included, is written on the reply, never swallowed.",
  httpRoutes: {
    [askCardEndpoint.route]: handleAskCard,
    [retryReplyEndpoint.route]: handleRetryReply,
  },
  contributions: [
    IdKinds.Kind({ kind: askMessageIdKind }),
    ...askMessagesServed.declare,
  ],
  register: [askReplyJob],
} satisfies ServerPluginDefinition;
