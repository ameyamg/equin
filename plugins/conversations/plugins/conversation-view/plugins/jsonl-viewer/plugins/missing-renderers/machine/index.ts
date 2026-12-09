import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { reportMissingRenderer } from "../core";
import {
  handleReportMissingRenderer,
  missingRenderersStream,
} from "./internal/stream";

export default {
  description:
    "The Missing renderers supervisor event stream (kinds tool / event / attachment): POST /api/missing-renderers, sent by the transcript's generic fallback views when a row is drawn that no renderer handles, publishes one event keyed by kind and dispatch key (a tool name, an event kind, an attachment subtype), its ref the conversation it was seen in — so every sighting of one tool folds into one line of the routed role's next message.",
  contributions: [missingRenderersStream],
  httpRoutes: { [reportMissingRenderer.route]: handleReportMissingRenderer },
} satisfies MachinePluginDefinition;
