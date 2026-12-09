import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export { useReportMissingRenderer } from "./internal/use-report-missing-renderer";

export default {
  description:
    "useReportMissingRenderer(kind, conversationId): called by the transcript's stand-in fallback views (unknown event, generic tool card, generic attachment); when the nearest dispatch fell back it sends the row's dispatch key to the Missing renderers supervisor stream, once per page per (kind, key), where the subtree has a machine.",
  contributions: [],
} satisfies PluginDefinition;
