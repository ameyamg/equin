import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { JsonlViewerTool } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import {
  ExitCleanInputSchema,
  ExitCleanToolView,
} from "./components/exit-clean-tool-view";

export default {
  description:
    "Renders exit_clean MCP tool calls from the call's typed result (exit-precondition's readExitCleanResult): an accepted close is one quiet line (all smooth); a refusal reads Close refused, the conversation stays open, and opens with what must be settled; a failure or an unreadable result opens with the tool's answer.",
  contributions: [
    JsonlViewerTool.Renderer({
      match: /exit_clean$/,
      icon: symbol("logout"),
      input: ExitCleanInputSchema,
      component: ExitCleanToolView,
    }),
  ],
} satisfies PluginDefinition;
