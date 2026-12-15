import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ExternalService } from "@plugins/integrations/plugins/billing/server";
import {
  internetReprobeJob,
  startInternetWatch,
  stopInternetWatch,
} from "./internal/internet";
import { connectivityCheck } from "./internal/probe";
import { internetOutagesServed } from "./internal/served";

export { noteNetworkChange, noteUnreachable } from "./internal/internet";

export default {
  description:
    "Whether the machine reaches the internet, as the internet.outages live value (this backend's recent outages, kept in memory): a call that never reached its host — through any service client (billing's watchServiceCalls), or noteUnreachable(err) from a caller outside them — asks one confirming probe of Google's connectivity check (connectivity-check, http generate_204: anything but the 204 is a captive portal); a failed probe opens an outage at the earliest failure it answered. A network change (noteNetworkChange, from the machine half) always probes; a call that reached its host, and the internet.reprobe job enqueued 30 s after each failed probe, probe only while an outage is open; a probe that gets through closes it.",
  register: [internetReprobeJob],
  onReady: startInternetWatch,
  onShutdown: stopInternetWatch,
  contributions: [
    ExternalService(connectivityCheck),
    ...internetOutagesServed.declare,
  ],
} satisfies ServerPluginDefinition;
