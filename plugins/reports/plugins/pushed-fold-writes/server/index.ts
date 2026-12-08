import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ReportKind } from "@plugins/reports/server";
import {
  PUSHED_FOLD_WRITE_HOT_KIND,
  PushedFoldWriteHotPayloadSchema,
  pushedFoldWriteHotFingerprint,
} from "../core";
import { writeHotHandler } from "./internal/write-hot-handler";
import {
  PUSHED_FOLD_WRITE_HOT_NOTIF_COOLDOWN_MS,
  renderWriteHotTask,
} from "./internal/write-hot-task";

export default {
  description:
    "Pushed-fold-write-hot report kind: drains change-feed's pushedFoldWriteHotSink — an entity-extension side table folded into a pushed live set (an `all` set or a preloaded window) that the change feed saw written past its budget, i.e. an exposure missing its `writeHot` declaration — into one deduped report per table (debounced 10 min). Renders an investigation task naming the table, the sets folding it and the fix.",
  contributions: [
    ReportKind({
      kind: PUSHED_FOLD_WRITE_HOT_KIND,
      schema: PushedFoldWriteHotPayloadSchema,
      fingerprint: pushedFoldWriteHotFingerprint,
      meta: {
        tag: "[write-hot]",
        notif: "A pushed live set folds a write-hot exposure",
        variant: "warning",
        category: "slow-op",
        notifCooldownMs: PUSHED_FOLD_WRITE_HOT_NOTIF_COOLDOWN_MS,
      },
      renderTask: renderWriteHotTask,
    }),
  ],
  sinkHandlers: [writeHotHandler],
} satisfies ServerPluginDefinition;
