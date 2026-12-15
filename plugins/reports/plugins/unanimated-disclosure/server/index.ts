import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ReportKind } from "@plugins/reports/server";
import {
  UnanimatedDisclosurePayloadSchema,
  unanimatedDisclosureFingerprint,
} from "../core";
import {
  renderUnanimatedDisclosureTask,
  UNANIMATED_DISCLOSURE_NOTIF_COOLDOWN_MS,
} from "./internal/unanimated-disclosure-task";

export default {
  description:
    "Unanimated-disclosure report kind: validates collapsible's fold-check faults (a trigger flipped open with no mounted FoldMotion holding its fold token to unfold it — nothing drew the region, or the fold was itself gated on open), fingerprints by cause + trigger, and renders a task naming the trigger. Re-arms every 6h.",
  contributions: [
    ReportKind({
      kind: "unanimated-disclosure",
      schema: UnanimatedDisclosurePayloadSchema,
      fingerprint: unanimatedDisclosureFingerprint,
      meta: {
        tag: "[unanimated-disclosure]",
        notif: "A disclosure opened with no fold motion",
        // `warning`: the content still shows; only the motion is missing.
        variant: "warning",
        category: "error",
        notifCooldownMs: UNANIMATED_DISCLOSURE_NOTIF_COOLDOWN_MS,
      },
      renderTask: renderUnanimatedDisclosureTask,
    }),
  ],
} satisfies ServerPluginDefinition;
