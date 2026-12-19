import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { ActionBar } from "@plugins/shell/plugins/action-bar/web";
import { HealthReport } from "./slots";
import { HealthReportButton } from "./components/health-report-button";

export { HealthReport } from "./slots";
// One line of the report drawn from its parts: what an exhibit of a
// contributor's row renders, so it is the row itself, never a lookalike.
export { HealthLineView, HealthRequestsView } from "./components/health-row";
// What rows share so two of them never draw the same thing two ways: the
// next-step button on a row's line, and the "behind main · shipped when" line.
export { HealthStepButton } from "./components/health-step";
export { behindMainSummary } from "./internal/behind-summary";
export { ownFailure } from "../core";
export type {
  CausedBy,
  CauseFailure,
  HealthCause,
  HealthOutage,
  HealthOutages,
  OwnFailure,
  HealthInfo,
  HealthMark,
  HealthReportRow,
  HealthState,
  HealthStatus,
  InfoRow,
  SetItem,
  SetItemProps,
  SetRequests,
  SetRow,
  SetRows,
  StatusRow,
} from "../core";

export default {
  description:
    "Unified health report: one dot merging every HealthReport.Row contribution (critical > attention > unknown > info > ok — info is a quiet grey (the neutral status tone): worth knowing and not a problem, so it is not counted — blue (live) only while transitioning, work in progress; each level's dot is painted by its status tone — with a count of rows needing a look), opening a popover that lists the rows in the slot's reorder layout order, the layout's overflow rows behind a chevron at the end unless one needs a look. An attention a row gives an `acknowledge` key draws Acknowledge: acknowledged, its row is shown as a grey info with Undo, while the dot and the verdict read it as ok, until its key changes. A failure whose causedBy names a HealthReport.Cause and lies inside one of that cause's outages is explained: not counted, no colour, listed grey under a '<label> since <time>' line first in the report, the cause's mark on the dot while its outage lasts or it explains a failure. Owns the slot, and contributes its button as the action bar's leading mark (ActionBar.Lead); knows no contributor.",
  contributions: [
    // The bar's always-visible leading mark. A companion of the bar, so it
    // ships wherever the bar does.
    ActionBar.Lead({
      id: "health-report",
      component: HealthReportButton,
      companion: true,
    }),
  ],
  slots: HealthReport,
} satisfies PluginDefinition;
