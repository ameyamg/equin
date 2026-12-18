import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { idChip } from "@plugins/active-data/plugins/id-chip/web";
import { opensPane } from "@plugins/primitives/plugins/app-shell/web";
import { Pane } from "@plugins/primitives/plugins/pane/web";
import { Shell } from "@plugins/shell/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { decisionIdKind } from "@plugins/tasks/plugins/decisions/core";
import { DECISION_CHIP_SURFACES } from "../core";
import { DecisionsSource, decisionsSource } from "./components/decisions-view";
import { useNeedsYouCount } from "./components/needs-count";
import { useDecisionPane, useDecisionReferent } from "./internal/presenter";
import { decisionDetailPane, decisionsPane } from "./panes";
import { DecisionsSources } from "./slots";
import { decisionTaskPresentation } from "./internal/task-options";

export { decisionDetailPane, decisionsPane } from "./panes";

export default {
  description:
    "The Decisions inbox in the agent manager: the Decisions sidebar entry with the count of decisions waiting on the user (Needs you and FYI, a grouping of the derived tab), the decisions pane — one source (the decisions.list window) and a view bar of filters over its derived tab: Inbox / Answered / Closed (Inbox holds Needs you and FYI together, Needs you first in each agent's group — each view chip counting its own, live), grouped by the agent waiting on it (its task, labelled by the task's title), each row the state dot, question, new mark, label and the drafted answer, with the SubmitBar at its foot — and the decision detail beside it (the agent, then DecisionCard answered in place, 1–9 picking an option; opening it marks it seen). A `dec-…` id in a transcript is a chip opening that pane.",
  contributions: [
    decisionTaskPresentation,
    Pane.Register({ pane: decisionsPane }),
    Pane.Register({ pane: decisionDetailPane }),
    Shell.Sidebar({
      id: "decisions",
      title: "Decisions",
      icon: symbol("inbox"),
      opens: opensPane(decisionsPane, {}),
      useCount: useNeedsYouCount,
    }),
    // The pane's one source: every decision. Its views (Inbox, Answered,
    // Closed) are filters over the derived tab, in the surface's config.
    DecisionsSources({
      source: decisionsSource,
      title: "Decisions",
      icon: symbol("inbox"),
      views: ["list"],
      component: DecisionsSource,
    }),
    ...idChip({
      presenter: {
        kind: decisionIdKind,
        icon: symbol("inbox"),
        useReferent: useDecisionReferent,
        usePane: useDecisionPane,
      },
      surfaces: DECISION_CHIP_SURFACES,
    }),
  ],
  slots: {
    decisions: decisionsPane,
    "decision-detail": decisionDetailPane,
    sources: DecisionsSources,
  },
} satisfies PluginDefinition;
