import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { JsonlViewerTool } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import {
  RequestAccountWriteInputSchema,
  RequestAccountWriteView,
  RequestMainWriteInputSchema,
  RequestMainWriteView,
} from "./components/request-main-write-view";

export default {
  description:
    "Renders request_main_write, request_box_window and request_account_write MCP tool calls as the live request card (auth/privileged-access's GrantCard): the agent's reason and window length, Approve with Touch ID / Deny while it waits, then the open window's writes and Close now.",
  contributions: [
    JsonlViewerTool.Renderer({
      match: /request_(main_write|box_window)$/,
      icon: symbol("shield"),
      input: RequestMainWriteInputSchema,
      component: RequestMainWriteView,
    }),
    JsonlViewerTool.Renderer({
      match: /request_account_write$/,
      icon: symbol("shield"),
      input: RequestAccountWriteInputSchema,
      component: RequestAccountWriteView,
    }),
  ],
} satisfies PluginDefinition;
