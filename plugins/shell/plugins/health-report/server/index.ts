import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import {
  acknowledgeHealthEndpoint,
  unacknowledgeHealthEndpoint,
} from "../core";
import { handleAcknowledge, handleUnacknowledge } from "./internal/routes";
import { healthAcknowledgementsServed } from "./internal/resource";

export default {
  description:
    "Owns the health_acknowledgement table — one row per acknowledged health row (the condition key acknowledged, when) — served as the health-report.acknowledgements live collection (boot-preloaded), with the acknowledge upsert and the un-acknowledge delete.",
  httpRoutes: {
    [acknowledgeHealthEndpoint.route]: handleAcknowledge,
    [unacknowledgeHealthEndpoint.route]: handleUnacknowledge,
  },
  contributions: [...healthAcknowledgementsServed.declare],
} satisfies ServerPluginDefinition;
