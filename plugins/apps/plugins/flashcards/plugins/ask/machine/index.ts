import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import {
  askCardEndpoint,
  retryReplyEndpoint,
  rewindThreadEndpoint,
} from "../core";
import {
  handleAskCard,
  handleRetryReply,
  handleRewindThread,
} from "./internal/handlers";
import { askReplyJob } from "./internal/job";

export default {
  description:
    "Ask an agent about a card, desktop half (the endpoints are declared needsMachine: the reply is a Claude call, which needs the computer): POST /api/flashcards/rounds/:roundId/ask stores the question and a pending reply and enqueues flashcards.ask-reply — one Sonnet call given the card as its kind tells it (both sides), how the user last answered it and the thread's last exchanges, made to answer paragraphs, bullets and the kind's own rows — POST /api/flashcards/ask/:messageId/retry writes a failed reply again, and POST /api/flashcards/ask/:messageId/rewind deletes a question of the turn on screen and what follows it. A failure, the Claude usage limit included, is written on the reply, never swallowed.",
  httpRoutes: {
    [askCardEndpoint.route]: handleAskCard,
    [retryReplyEndpoint.route]: handleRetryReply,
    [rewindThreadEndpoint.route]: handleRewindThread,
  },
  register: [askReplyJob],
} satisfies MachinePluginDefinition;
