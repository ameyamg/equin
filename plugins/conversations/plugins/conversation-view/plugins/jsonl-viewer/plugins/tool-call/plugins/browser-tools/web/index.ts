import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { JsonlViewerTool } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import { BrowserToolView } from "./components/browser-tool-view";
import { browserToolIcon } from "./internal/tool-icon";
import {
  BROWSER_TOOL_MATCH,
  BrowserCallInputSchema,
} from "./internal/describe";

export default {
  description:
    "Renders browser calls — the agent browser's browser_* MCP tools and the Claude in Chrome extension's tools (computer, navigate, tabs, read_page, …, any of them) — as the salient input (URL with an Open link, first line of the script, action and target with what the agent said it is for, query, viewport) with the call's code or action list and its result text folded beneath; a returned screenshot shows as a thumbnail opening the image viewer, a Chrome tab listing as its tabs. An equin screenshot's frame is the browser-recording footer's.",
  contributions: [
    JsonlViewerTool.Renderer({
      match: BROWSER_TOOL_MATCH,
      icon: browserToolIcon,
      component: BrowserToolView,
      input: BrowserCallInputSchema,
      partialInput: BrowserCallInputSchema,
    }),
  ],
} satisfies PluginDefinition;
