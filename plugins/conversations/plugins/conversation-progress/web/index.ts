import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { conversationPane } from "@plugins/conversations/plugins/conversation-view/web";
import { Item } from "@plugins/conversations/plugins/conversation-ui/plugins/item/web";
import { FieldPresentation } from "@plugins/network/plugins/live/web";
import { conversationProgressShape } from "../core";
import { ProgressBarToolbar } from "./components/progress-bar-toolbar";
import { ProgressBarRow } from "./components/progress-bar-row";

export default {
  description:
    "4-step progress bar (started → designed → implemented → pushed) in the conversation toolbar and sidebar chip (drawn from the row's exposed phase when the list folds it), and the Progress field of every conversation list.",
  contributions: [
    conversationPane.Actions({ id: "progress", component: ProgressBarToolbar }),
    Item.Chips({ id: "progress", component: ProgressBarRow }),
    // Fields of every list whose rows are conversations (the History, All
    // conversations): the phase. Whether one is classified yet is what the
    // ring reads, never something to show.
    FieldPresentation.Register({
      owner: conversationProgressShape.exposure,
      fields: { classified: { visible: false } },
    }),
  ],
} satisfies PluginDefinition;
