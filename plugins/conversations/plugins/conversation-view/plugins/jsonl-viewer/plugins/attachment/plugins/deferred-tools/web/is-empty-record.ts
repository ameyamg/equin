import type { JsonlEvent } from "@plugins/conversations/plugins/transcript-source/core";

/**
 * A `deferred_tools_record` with no entries lists no tools: the harness writes
 * one after every tool call only to carry `toolInputCopies` (which copy of the
 * call's input to replay to the API — its own bookkeeping, never shown to the
 * model). Drawn, it was a "Deferred tools · 0 tools" row after every call.
 */
export function isEmptyDeferredToolsRecord(event: JsonlEvent): boolean {
  if (event.kind !== "attachment" || event.subtype !== "deferred_tools_record")
    return false;
  const entries = (event.attachment as { entries?: unknown }).entries;
  return Array.isArray(entries) && entries.length === 0;
}
