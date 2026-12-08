import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Reports } from "@plugins/reports/web";
import { unboundedWindowReportSink } from "@plugins/primitives/plugins/virtual-rows/web";
import { drain } from "@plugins/primitives/plugins/report-sink/web";
import { ReportSinks } from "@plugins/reports/plugins/collectors/web";
import { collectUnboundedWindow } from "./internal/unbounded-window-collector";
import { UnboundedWindowKindView } from "./components/unbounded-window-kind-view";

export default {
  description:
    "Unbounded-window collector: drains virtual-rows' unboundedWindowReportSink into a deduped report whenever a windowed list's scroller grows with its content (so every row is drawn), plus the Debug → Reports summary view.",
  contributions: [
    ReportSinks.Collector({
      from: "primitives.virtual-rows",
      collect: drain(unboundedWindowReportSink, collectUnboundedWindow),
      companion: true,
    }),
    Reports.KindView({
      match: "unbounded-window",
      component: UnboundedWindowKindView,
    }),
  ],
} satisfies PluginDefinition;
