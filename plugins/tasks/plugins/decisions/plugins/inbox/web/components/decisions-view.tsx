import { useMemo, type ReactElement } from "react";
import {
  DataViewSwitcher,
  defineDataView,
  fieldOverrides,
  liveDataSource,
  type DataViewLiveSourceProps,
} from "@plugins/primitives/plugins/data-view/web";
import type { DataViewSection } from "@plugins/primitives/plugins/data-view/core";
import {
  decisionsList,
  type DecisionRow,
  type DecisionTab,
} from "@plugins/tasks/plugins/decisions/core";
import {
  decisionDraftField,
  decisionPillField,
  NewMark,
  useDecisionDrafts,
} from "@plugins/tasks/plugins/decisions/web";
import { DecisionsSources, type DecisionsHostProps } from "../slots";
import { AgentConversationAction } from "./agent-link";
import { decisionsStepper } from "../internal/stepper";

// Marker scraped by codegen (data-views.generated.ts). Must live in web/**.
// Its views are authored in `config/tasks/decisions/inbox/tasks.decisions.jsonc`.
const DECISIONS_VIEW = defineDataView("tasks.decisions");

// Every decision, as live key-range pages of `decisions.list` — the pane's
// ONE source. Its views (Inbox, Answered, Closed, authored in config) are
// filters over the derived `tab`, so each view's groups, search and count
// are its own. A reply, a consumed answer or a close moves a row between
// views live.
export const decisionsSource = liveDataSource(decisionsList, {
  surface: DECISIONS_VIEW,
  searchable: ["question", "label"],
  unscoped: {
    reason:
      "a user's inbox of at most a few hundred open questions, read by tab and grouped by agent: a custom column would sort and filter nothing the derived fields do not",
  },
});

/**
 * The derived tabs the Inbox holds: every decision waiting on the user —
 * Needs you and FYI together (an FYI still asks for a "Got it"). The Inbox
 * view's filter (`tab is any of needs, fyi`, config) and the sidebar's count
 * both say this.
 */
export const INBOX_TABS = [
  "needs",
  "fyi",
] as const satisfies readonly DecisionTab[];

/** Each preset view's own empty words; a view the user made gets the generic narrowed state. */
const EMPTY: Record<string, string> = {
  inbox: "Nothing needs you.",
  answered: "Nothing answered: no answer of yours is waiting on its agent.",
  closed: "No decision closed yet.",
};

/**
 * The Decisions inbox: every decision an agent opened, one view bar over
 * Inbox (Needs you and FYI), Answered and Closed — filters over one source,
 * each chip counting its view live — each grouped by the agent waiting on it
 * (the authored views).
 */
export function DecisionsView(hostProps: DecisionsHostProps): ReactElement {
  return (
    <DataViewSwitcher
      storageKey={DECISIONS_VIEW}
      sources={DecisionsSources}
      hostProps={hostProps}
      defaultView="inbox"
      viewCounts
    />
  );
}

/** Every decision; the active view's `tab` filter narrows it server-side. */
export function DecisionsSource({
  source,
  hostProps,
  render,
}: DataViewLiveSourceProps<DecisionsHostProps, typeof decisionsSource>) {
  const { drafts } = useDecisionDrafts();
  const fields = useMemo(
    () => [decisionPillField, decisionDraftField(drafts)],
    [drafts],
  );
  return render<DecisionRow>({
    source,
    overrides,
    extraFields: fields,
    recipe: "inbox",
    place: PLACE,
    selectedRowId: hostProps.selectedId,
    rowActivation: (r) => hostProps.linkTo(r.id),
    // j / k read the next / previous decision, as the rows are drawn; the
    // open decision's pane steps the same way once it is answered.
    viewOptions: STEP_KEYS,
    headerActions: agentHeaderAction,
    emptyState: ({ viewId }) => {
      const text = EMPTY[viewId];
      return text === undefined ? undefined : <>{text}</>;
    },
  });
}

const STEP_KEYS = { list: { stepKeys: decisionsStepper } } as const;

/**
 * A group header's Open conversation, when its rows all belong to one agent
 * (the authored grouping, by `taskId`; a regrouping that mixes agents gets
 * none). The section's rows are this source's: `DecisionRow`s, typed
 * `unknown` by the DataView's section-wide callback.
 */
function agentHeaderAction(
  section: DataViewSection<unknown>,
): ReactElement | null {
  const rows = section.entries.map((e) => e.row as DecisionRow);
  const first = rows[0];
  if (first === undefined || rows.some((r) => r.taskId !== first.taskId))
    return null;
  return (
    <AgentConversationAction taskId={first.taskId} title={first.taskTitle} />
  );
}

/** Where each field sits on a row: the state dot leads, the question is the title, the new mark after it. */
const PLACE = {
  pill: "lead",
  isNew: "afterTitle",
  draft: "line2",
  label: "line2",
  outcome: "line2",
  openedAt: "edge",
} as const;

// How the collection's fields present here. `taskTitle` is the grouping (the
// agent waiting on the decision), never a printed column; the tab is what
// each view filters by.
const overrides = fieldOverrides(decisionsList, {
  question: { primary: true },
  taskTitle: { visible: false },
  // The grouping: the agent waiting on it, by its task (two agents sharing a
  // title are two groups), labelled by the task's title.
  taskId: { visible: false },
  tab: { visible: false },
  state: { visible: false },
  fromDecisionId: { visible: false },
  updatedAt: { visible: false },
  closedAt: { visible: false },
  pendingQuestions: { visible: false },
  unconsumedAnswers: { visible: false },
  isNew: { cell: (r) => (r.isNew ? <NewMark /> : null) },
});
