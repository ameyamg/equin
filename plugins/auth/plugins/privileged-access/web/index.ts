import {
  Core,
  type PluginDefinition,
} from "@plugins/framework/plugins/web-sdk/core";
import { Pane } from "@plugins/primitives/plugins/pane/web";
import { Settings } from "@plugins/apps/plugins/settings/plugins/shell/web";
import { IdKinds } from "@plugins/ids/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { privilegedAuditIdKind, privilegedGrantIdKind } from "../core";
import { privilegedAccessPane, privilegedGrantPane } from "./panes";
import { LiveWritesBanner } from "./components/live-writes-banner";
import { HealthReport } from "@plugins/shell/plugins/health-report/web";
import {
  OpenWindowDetail,
  useOpenWindowRows,
} from "./components/open-windows-row";

export { GrantCard } from "./components/grant-card";
export { privilegedGrantPane } from "./panes";

export default {
  description:
    "Settings → Privileged access: main's write gate — the enforce switch (off by default: watch mode), agents' requests to change main and their windows (each a GrantCard: Approve with Touch ID — the first Approve makes the passkey — or Deny, then the window's writes and Close now), the approver passkeys (add a recovery or another approving passkey, remove one: each signed by an existing one), the audit, and the watch list of writes main would refuse; one grant's card as its own pane (privilegedGrantPane, grant/:grantId), what a pgr-… id opens. GrantCard is also what the transcript draws for request_main_write and request_account_write. On an agent checkout, a banner over the whole page while the user let it write to one of their real accounts (privileged-access.account-windows): the account, until when, and how many writes went through. The health report's privileged windows: one row per grant an agent is waiting on (attention: your Touch ID is asked for, expanding to its GrantCard's Approve / Deny) or holds open (info, with a shield mark on the dot: a box window, a main write window, live account writes, saying until when and why, expanding to its GrantCard's Close now); nothing while none is asked for or open.",
  slots: { privilegedAccessPane, privilegedGrantPane },
  contributions: [
    Pane.Register({ pane: privilegedAccessPane }),
    Pane.Register({ pane: privilegedGrantPane }),
    IdKinds.Kind({ kind: privilegedGrantIdKind }),
    IdKinds.Kind({ kind: privilegedAuditIdKind }),
    Core.Root({ component: LiveWritesBanner, scope: "page" }),
    HealthReport.Row({
      kind: "set",
      id: "privileged-windows",
      title: "Privileged windows",
      useRows: useOpenWindowRows,
      component: OpenWindowDetail,
    }),
    Settings.Sidebar({
      id: "privileged-access",
      title: "Privileged access",
      icon: symbol("shield"),
      opens: { pane: privilegedAccessPane, params: {} },
    }),
  ],
} satisfies PluginDefinition;
