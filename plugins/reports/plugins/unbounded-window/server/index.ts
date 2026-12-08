import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ReportKind } from "@plugins/reports/server";
import {
  UnboundedWindowPayloadSchema,
  unboundedWindowFingerprint,
} from "../core";
import {
  renderUnboundedWindowTask,
  UNBOUNDED_WINDOW_NOTIF_COOLDOWN_MS,
} from "./internal/unbounded-window-task";

export default {
  description:
    "Unbounded-window report kind: validates virtual-rows' fault payloads (a windowed list whose scroller grows with its content, so the window's viewport is the whole list and every row is drawn), fingerprints by the list's pane (innermost UI-context region) + origin (excluding the scroller's description, sizes and counts), and renders a task naming the scroller and how to bound it. Re-arms periodically (6h) since the layout reproduces on every mount.",
  contributions: [
    ReportKind({
      kind: "unbounded-window",
      schema: UnboundedWindowPayloadSchema,
      fingerprint: unboundedWindowFingerprint,
      meta: {
        tag: "[unbounded-window]",
        notif: "A windowed list draws every row",
        // `warning`: the list works, it only costs a render per row.
        variant: "warning",
        category: "error",
        notifCooldownMs: UNBOUNDED_WINDOW_NOTIF_COOLDOWN_MS,
      },
      renderTask: renderUnboundedWindowTask,
    }),
  ],
} satisfies ServerPluginDefinition;
