import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import {
  startNetworkChangeWatch,
  stopNetworkChangeWatch,
} from "./internal/network-changes";

export default {
  description:
    "Tells the internet monitor of every network change the OS reports — configd's network_change notification on macOS (notifyutil -1, one bounded child per change), ip monitor route on Linux — so a wifi going off opens the outage at once and its return closes it without polling.",
  onReady: startNetworkChangeWatch,
  onShutdown: stopNetworkChangeWatch,
} satisfies MachinePluginDefinition;
