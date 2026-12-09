import { defineDataViewSources } from "@plugins/primitives/plugins/data-view/web";
import type { LinkTarget } from "@plugins/primitives/plugins/link-gesture/core";

/** What the Decisions pane hands its source: the selection and where a row goes. */
export interface DecisionsHostProps {
  selectedId: string | undefined;
  /** Where a row goes: a link, so middle- / ⌘-click open it in a browser tab. */
  linkTo: (id: string) => LinkTarget;
}

/**
 * The Decisions inbox's source: every decision (`decisions.list`), one source
 * whose views — Inbox (Needs you and FYI), Answered, Closed — filter it by
 * the derived tab.
 */
export const DecisionsSources = defineDataViewSources<DecisionsHostProps>();
