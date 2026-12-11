import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { attachmentRenderer } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/attachment/web";
import { JsonlViewer } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/web";
import { DeferredToolsDeltaView } from "./components/deferred-tools-delta-view";
import { DeferredToolsRecordView } from "./components/deferred-tools-record-view";
import { isEmptyDeferredToolsRecord } from "./is-empty-record";

export default {
  description:
    "Renders both spellings of the deferred-tool roster: the full deferred_tools_record listing (an empty one — the harness's per-call tool-input bookkeeping — hidden) and the deferred_tools_delta showing tools becoming available or removed mid-session.",
  contributions: [
    ...attachmentRenderer({
      match: "deferred_tools_delta",
      component: DeferredToolsDeltaView,
      role: "context",
    }),
    // The same subject in its full-list form. One plugin owns both spellings so
    // "which deferred tools exist" can never grow two unrelated-looking rows.
    ...attachmentRenderer({
      match: "deferred_tools_record",
      component: DeferredToolsRecordView,
      role: "context",
    }),
    JsonlViewer.EventFilter({
      id: "empty-deferred-tools-record",
      hide: isEmptyDeferredToolsRecord,
    }),
  ],
} satisfies PluginDefinition;
