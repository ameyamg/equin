import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Reports } from "@plugins/reports/web";
import { pressedMovedSink } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/web";
import { drain } from "@plugins/primitives/plugins/report-sink/web";
import { ReportSinks } from "@plugins/reports/plugins/collectors/web";
import { collectScrollAnchorMoved } from "./internal/scroll-anchor-moved-collector";
import { ScrollAnchorMovedKindView } from "./components/scroll-anchor-moved-kind-view";

export default {
  description:
    "Scroll-anchor-moved collector: drains auto-scroll's pressedMovedSink into a report whenever the element the reader pressed in a scroller moved, with no scroll input from them, before the motion the press started settled — naming the scroller and the pressed element (lineage, source line, owner) and carrying the per-frame trace — once per scroller per page, plus the Debug → Reports summary view.",
  contributions: [
    ReportSinks.Collector({
      from: "primitives.dom.auto-scroll",
      collect: drain(pressedMovedSink, collectScrollAnchorMoved),
      companion: true,
    }),
    Reports.KindView({
      match: "scroll-anchor-moved",
      component: ScrollAnchorMovedKindView,
    }),
  ],
} satisfies PluginDefinition;
