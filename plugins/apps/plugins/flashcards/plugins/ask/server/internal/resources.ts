import { serveCollection } from "@plugins/network/plugins/live/server";
import { flashcardsAskMessages } from "../../core";
import { _flashcardsAskMessages } from "./tables";

export const askMessagesServed = serveCollection(flashcardsAskMessages, {
  from: _flashcardsAskMessages,
});
