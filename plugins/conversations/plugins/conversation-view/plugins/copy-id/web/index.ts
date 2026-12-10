import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { conversationPane } from "@plugins/conversations/plugins/conversation-view/web";
import { CopyIdButton } from "./components/copy-id-button";

export default {
  description:
    "Copy-id button beside the conversation title in the pane header: copies the conversation's `conv-…` id, shown while the header row is hovered.",
  contributions: [
    conversationPane.Actions({ id: "copy-id", component: CopyIdButton }),
  ],
} satisfies PluginDefinition;
