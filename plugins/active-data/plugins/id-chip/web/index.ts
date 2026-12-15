import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export { idChip } from "./internal/id-chip";
export type { IdChipQualifier } from "./internal/id-chip";
export { rowReferent } from "./internal/row-referent";
export { IdChip } from "./components/id-chip";

export default {
  description:
    "Id chips, web half: idChip({ presenter, surfaces, qualifier?, hint? }) mints a kind's IdKinds.Presenter together with its inline chip — the pattern derived from the kind (never re-typed), ONE chip for every kind (the referent's title, its look — leading / label / trailing — from useReferent, opened through PaneChip: current while its pane is open, a second click closes it; an inert aria-busy chip while loading — inert but not aria-busy while its read is held off screen; the text as written when missing), optionally carrying a first-meeting hint (declared to the hints engine, anchored on and requested by every resolved chip). rowReferent folds a live by-id row read into a presenter's referent state. <IdChip id/> draws any registered id's chip outside the inline-chip hosts, finding its presenter by kind.",
  contributions: [],
} satisfies PluginDefinition;
