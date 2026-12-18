import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ReportKind } from "@plugins/reports/server";
import { RingCutPayloadSchema, ringCutFingerprint } from "../core";
import {
  renderRingCutTask,
  RING_CUT_NOTIF_COOLDOWN_MS,
} from "./internal/ring-cut-task";

export default {
  description:
    "Ring-cut report kind: validates the page ring watch's faults (a painted ring cut by a clipping ancestor or the window on a side where its element is whole, or painted over by something opaque in its scroller), fingerprints by cause + the ring's element (its source line, else lineage), and renders a task naming the element, the ring as computed, what cuts or covers it and the primitive to draw it with. Re-arms every 6h.",
  contributions: [
    ReportKind({
      kind: "ring-cut",
      schema: RingCutPayloadSchema,
      fingerprint: ringCutFingerprint,
      meta: {
        tag: "[ring-cut]",
        notif: "A ring is drawn cut or covered",
        // `warning`: the element still works; its mark is drawn partly.
        variant: "warning",
        category: "error",
        notifCooldownMs: RING_CUT_NOTIF_COOLDOWN_MS,
      },
      renderTask: renderRingCutTask,
    }),
  ],
} satisfies ServerPluginDefinition;
