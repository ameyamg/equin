import { symbol, type IconRef } from "@plugins/ui/plugins/icons/core";
import type { ToolCall } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/core";
import { browserToolOf } from "./describe";

/** Chrome's tool names spelled as equin's, where the two are the same act. */
const CHROME_AS_EQUIN: Record<string, string> = {
  computer: "act",
  javascript_tool: "javascript",
  read_console_messages: "console",
  read_network_requests: "network",
  resize_window: "viewport",
  browser_batch: "batch",
  tabs_context_mcp: "tabs",
  tabs_create_mcp: "tabs",
  tabs_close_mcp: "tabs",
};

/** The glyph of a browser call's timeline node, by which browser tool it is. */
export function browserToolIcon(event: ToolCall): IconRef {
  const { family, tool: name } = browserToolOf(event.name);
  const tool = family === "chrome" ? (CHROME_AS_EQUIN[name] ?? name) : name;
  switch (tool) {
    case "navigate":
      return symbol("language");
    case "screenshot":
      return symbol("photo-camera");
    case "javascript":
      return symbol("code");
    case "act":
      return symbol("mouse");
    case "find":
      return symbol("search");
    case "get_page_text":
    case "read_page":
      return symbol("article");
    case "console":
      return symbol("terminal");
    case "network":
      return symbol("lan");
    case "viewport":
      return symbol("aspect-ratio");
    case "tabs":
      return symbol("tab");
    case "batch":
      return symbol("list");
    case "close":
      return symbol("close");
    default:
      return symbol("web");
  }
}
