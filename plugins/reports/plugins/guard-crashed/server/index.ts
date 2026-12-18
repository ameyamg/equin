import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { guardCrashedKind } from "./internal/kind";

export default {
  description:
    "Guard-crashed report kind (category harness): a PreToolUse guard that threw while judging a tool call, filed by the guard runner through the report outbox. One row per guard, error class or code, and innermost repo frame; its task carries the stack and the call's input to reproduce it.",
  contributions: [guardCrashedKind],
} satisfies ServerPluginDefinition;
