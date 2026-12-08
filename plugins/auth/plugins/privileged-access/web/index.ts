import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Pane } from "@plugins/primitives/plugins/pane/web";
import { Settings } from "@plugins/apps/plugins/settings/plugins/shell/web";
import { IdKinds } from "@plugins/ids/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { privilegedAuditIdKind, privilegedGrantIdKind } from "../core";
import { privilegedAccessPane } from "./panes";

export { GrantCard } from "./components/grant-card";

export default {
  description:
    "Settings → Privileged access: main's write gate — the enforce switch (off by default: watch mode), agents' requests to change main and their windows (each a GrantCard: Approve with Touch ID — the first Approve makes the passkey — or Deny, then the window's writes and Close now), the approver passkeys (add a recovery or another approving passkey, remove one: each signed by an existing one), the audit, and the watch list of writes main would refuse. GrantCard is also what the transcript draws for request_main_write.",
  slots: { privilegedAccessPane },
  contributions: [
    Pane.Register({ pane: privilegedAccessPane }),
    IdKinds.Kind({ kind: privilegedGrantIdKind }),
    IdKinds.Kind({ kind: privilegedAuditIdKind }),
    Settings.Sidebar({
      id: "privileged-access",
      title: "Privileged access",
      icon: symbol("shield"),
      opens: { pane: privilegedAccessPane, params: {} },
    }),
  ],
} satisfies PluginDefinition;
