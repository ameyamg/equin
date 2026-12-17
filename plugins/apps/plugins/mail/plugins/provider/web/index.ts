import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { IdKinds } from "@plugins/ids/web";
import { threadIdKind } from "../core";
import { MailProviderUi } from "./slots";

export { MailProviderUi, type MailProviderConnectContribution } from "./slots";
export { MailProviderConnect } from "./components/provider-connect";
export { useThreadWebUrl } from "./components/use-thread-web-url";

export default {
  description:
    "Mail providers, web half: the MailProviderUi.Connect slot — each provider kind's connect surface, drawn in place of a mail list or thread its account cannot answer (not connected) — MailProviderConnect renders the registered ones (several: each, one under the other). Its contribution may name where a thread opens in the provider's own web app (threadUrl), read by useThreadWebUrl. Registers the mail thread id kind (thread-<provider id>).",
  contributions: [IdKinds.Kind({ kind: threadIdKind })],
  slots: MailProviderUi,
} satisfies PluginDefinition;
