import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Pane } from "@plugins/primitives/plugins/pane/web";
import { DebugApp } from "@plugins/apps/plugins/debug/plugins/shell/web";
import { reportsPane, reportDetailPane } from "./panes";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Notifications } from "@plugins/shell/plugins/notifications/web";
import { fixReportAction } from "./components/report-investigate";
import { ReportsSources } from "./slots";
import { ReportsSource, reportsSource } from "./components/reports-view";

export { reportsPane, reportDetailPane } from "./panes";

export default {
  description:
    "Debug pane listing all recorded reports (including low-signal/noise crashes) with kind, source, count, noise flag, fix status and linked task — one live source (reports.list) whose preset views are filters over it, each with its live count: Worklist (fixState open or regressed, noise excluded — the default) / Regressed / Fix pending / Fixed / Website visitors (errors pulled from deployed sites, source website-visitor, badged) / All / Feed; and a report notification's Fix (the fix-report notification action), the detail pane's investigate launch.",
  contributions: [
    Pane.Register({ pane: reportsPane }),
    Pane.Register({ pane: reportDetailPane }),
    DebugApp.Sidebar({
      id: "reports",
      title: "Reports",
      icon: symbol("bug-report"),
      opens: { pane: reportsPane, params: {} },
    }),
    // A report notification's Fix (`action.kind: "fix-report"`).
    Notifications.Action(fixReportAction),
    // The Reports pane's one source: every report. Its views (Worklist —
    // the default —, Regressed, Fix pending, Fixed, Website visitors, All,
    // Feed) are filters over it, in the surface's config.
    ReportsSources({
      source: reportsSource,
      title: "Reports",
      icon: symbol("bug-report"),
      views: ["table", "list"],
      component: ReportsSource,
    }),
  ],
  slots: {
    reports: reportsPane,
    "report-detail": reportDetailPane,
    sources: ReportsSources,
  },
} satisfies PluginDefinition;
