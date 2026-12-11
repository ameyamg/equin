import { liveCollection } from "@plugins/network/plugins/live/core";
import { ASK_MESSAGES_PER_CARD_MAX, askMessagesEntityRef } from "./entity";

/** Every thread of one card, its messages in order: `useLive(flashcardsAskMessages, { where: { cardId } })`. */
export const flashcardsAskMessages = liveCollection("flashcards.ask-messages", {
  from: askMessagesEntityRef,
  carry: {
    pick: [
      "id",
      "cardId",
      "roundId",
      "turn",
      "pos",
      "role",
      "state",
      "text",
      "reply",
      "createdAt",
    ],
  },
  id: "id",
  all: {
    by: ["cardId"],
    orderBy: [
      ["createdAt", "asc"],
      ["pos", "asc"],
    ],
    max: ASK_MESSAGES_PER_CARD_MAX,
  },
});
