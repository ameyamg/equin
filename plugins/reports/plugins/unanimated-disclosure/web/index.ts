import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Reports } from "@plugins/reports/web";
import { unanimatedDisclosureSink } from "@plugins/primitives/plugins/collapsible/web";
import { drain } from "@plugins/primitives/plugins/report-sink/web";
import { ReportSinks } from "@plugins/reports/plugins/collectors/web";
import { collectUnanimatedDisclosure } from "./internal/unanimated-disclosure-collector";
import { UnanimatedDisclosureKindView } from "./components/unanimated-disclosure-kind-view";

export default {
  description:
    "Unanimated-disclosure collector: drains collapsible's unanimatedDisclosureSink into a deduped report whenever a collapsible's trigger flips open with no mounted FoldMotion holding its fold token to unfold it (no-fold: nothing drew the region; mounted-open: the fold was itself gated on open), naming the trigger (lineage, source line, owner), plus the Debug → Reports summary view.",
  contributions: [
    ReportSinks.Collector({
      from: "primitives.collapsible",
      collect: drain(unanimatedDisclosureSink, collectUnanimatedDisclosure),
      companion: true,
    }),
    Reports.KindView({
      match: "unanimated-disclosure",
      component: UnanimatedDisclosureKindView,
    }),
  ],
} satisfies PluginDefinition;
