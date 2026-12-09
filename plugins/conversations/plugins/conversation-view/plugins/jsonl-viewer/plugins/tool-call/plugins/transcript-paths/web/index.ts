import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { JsonlViewerTool } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import {
  TranscriptPathsInputSchema,
  TranscriptPathsView,
} from "./components/transcript-paths-view";

export default {
  description:
    "Renders transcript_paths MCP tool calls as one line: the conversation's chip and the transcript file it answered (with + N more when the chain has several, listed inside), or what it found instead — no such conversation, no transcript on disk yet.",
  contributions: [
    JsonlViewerTool.Renderer({
      match: /__transcript_paths$/,
      icon: symbol("description"),
      input: TranscriptPathsInputSchema,
      component: TranscriptPathsView,
    }),
  ],
} satisfies PluginDefinition;
