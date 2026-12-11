import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { IdKinds } from "@plugins/ids/server";
import { askMessageIdKind } from "../core";
import { askMessagesServed } from "./internal/resources";

export { _flashcardsAskMessages } from "./internal/tables";

export default {
  description:
    "Ask an agent about a card, the record: flashcards_ask_messages (a card's threads — one per turn of the card in a round, so answering the card ends its thread — each question and the agent's reply: pending, done, or failed with why), served live per card as flashcards.ask-messages, and the fcask id kind. Portable: a host without the computer (the website's demo) still reads the threads; asking and the reply are the machine half's.",
  contributions: [
    IdKinds.Kind({ kind: askMessageIdKind }),
    ...askMessagesServed.declare,
  ],
} satisfies ServerPluginDefinition;
