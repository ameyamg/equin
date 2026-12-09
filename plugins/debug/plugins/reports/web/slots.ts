import { defineDataViewSources } from "@plugins/primitives/plugins/data-view/web";
import type { LinkTarget } from "@plugins/primitives/plugins/link-gesture/core";

/** What the Reports pane hands its source: the selection and where a row goes. */
export interface ReportsHostProps {
  selectedId: string | undefined;
  /** Where a row goes: a link, so middle- / ⌘-click open it in a browser tab. */
  linkTo: (id: string) => LinkTarget;
}

/**
 * The Reports pane's source: every report (`reports.list`), one source whose
 * views slice it by where each stands against its fix — the Worklist (open ∪
 * regressed, noise excluded: what a supervisor works from), Regressed, Fix
 * pending, Fixed, Website visitors, All and Feed — each a filter in config.
 */
export const ReportsSources = defineDataViewSources<ReportsHostProps>();
