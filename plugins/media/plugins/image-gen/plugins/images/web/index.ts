import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { IdKinds } from "@plugins/ids/web";
import { ConfigV2 } from "@plugins/config_v2/web";
import { HealthReport } from "@plugins/shell/plugins/health-report/web";
import { igcIdKind, igrIdKind, imageGenConfig, imgIdKind } from "../core";
import { useDefaultModelHealth } from "./internal/default-model-health";

export default {
  description:
    "Image records, web half: registers the igr / img / igc id kinds and the image-gen config (default model preference, monthly budget) for Settings → Config, and the health report's Image models row — info when a preferred default model id is not in the catalog (a provider not installed, or a stale id), or when none is (a request must then name its model).",
  contributions: [
    IdKinds.Kind({ kind: igrIdKind }),
    IdKinds.Kind({ kind: imgIdKind }),
    IdKinds.Kind({ kind: igcIdKind }),
    ConfigV2.WebRegister({ descriptor: imageGenConfig }),
    HealthReport.Row({
      kind: "status",
      id: "image-models",
      title: "Image models",
      useStatus: useDefaultModelHealth,
    }),
  ],
} satisfies PluginDefinition;
