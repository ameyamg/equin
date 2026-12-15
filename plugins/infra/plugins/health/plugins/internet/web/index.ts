import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { HealthReport } from "@plugins/shell/plugins/health-report/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { INTERNET_CAUSE } from "../core";
import { useInternetOutages } from "./internal/use-internet-outages";

export default {
  description:
    "The health report's internet cause: Offline, its wifi-off mark on the dot while an outage lasts or explains a failure, its outages read live from internet.outages — so a row whose failure never reached its host (unreachableStatus) is folded grey under 'Offline since …' instead of counted red.",
  contributions: [
    HealthReport.Cause({
      id: INTERNET_CAUSE,
      label: "Offline",
      icon: symbol("wifi-off"),
      useOutages: useInternetOutages,
    }),
  ],
} satisfies PluginDefinition;
