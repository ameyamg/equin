import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { ErrorBoundary } from "@plugins/primitives/plugins/error-boundary/web";
import { CrashDeliveryToast } from "./components/crash-delivery-toast";

export default {
  description:
    "Report streams, web half: a crash banner whose report is queued for the supervisor its Error reports stream is routed to raises a toast as soon as the supervisor is gathering it for its next message, so the user knows the crash is being handled.",
  contributions: [ErrorBoundary.Action({ component: CrashDeliveryToast })],
} satisfies PluginDefinition;
