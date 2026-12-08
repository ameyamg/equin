import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { DeploymentDetail } from "@plugins/apps/plugins/deploy/plugins/deployments/web";
import { IdKinds } from "@plugins/ids/web";
import { deployRequestIdKind } from "../core";
import { AutoUpdateSection } from "./components/auto-update-section";
import { RequestsSection } from "./components/requests-section";
import { investigateDeployRequests } from "./internal/investigate";

export default {
  description:
    "Two sections of a site's Settings tab: Auto-update (the daily window — on/off, the hour, the zone it is read in) and Deploy requests (a live DataView of who asked for which commit — an agent's ./equin deploy update or the window — and whether it is waiting, deploying, live or failed). A failed request offers Investigate (an agent briefed on the run that took it). Registers the dreq id kind.",
  contributions: [
    IdKinds.Kind({ kind: deployRequestIdKind }),
    investigateDeployRequests,
    DeploymentDetail.Section({
      id: "auto-update",
      label: "Auto-update",
      component: AutoUpdateSection,
      useDefaultOpen: () => true,
    }),
    DeploymentDetail.Section({
      id: "deploy-requests",
      label: "Deploy requests",
      component: RequestsSection,
      useDefaultOpen: () => false,
    }),
  ],
} satisfies PluginDefinition;
