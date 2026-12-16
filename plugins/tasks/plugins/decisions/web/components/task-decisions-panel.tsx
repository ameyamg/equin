import { useMemo, useRef, useState, type ReactElement } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import {
  mapResource,
  ResourceErrorInline,
  type ResourceResult,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  DataView,
  defineDataView,
  fieldOverrides,
  liveDataSource,
} from "@plugins/primitives/plugins/data-view/web";
import type { HostedToolbarParts } from "@plugins/primitives/plugins/data-view/core";
import type { ListDetailControls } from "@plugins/primitives/plugins/data-view/plugins/list/core";
import {
  CollapsibleChevron,
  FoldMotion,
  useCollapsible,
} from "@plugins/primitives/plugins/collapsible/web";
import { Clip } from "@plugins/primitives/plugins/css/plugins/clip/web";
import {
  Fill,
  fillClasses,
} from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import {
  Text,
  useTextVariantClass,
} from "@plugins/primitives/plugins/css/plugins/text/web";
import { Button, cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import {
  activationProps,
  linkProps,
} from "@plugins/primitives/plugins/link-gesture/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { navIcons } from "@plugins/ui/plugins/icons/core";
import type { LinkTarget } from "@plugins/primitives/plugins/link-gesture/core";
import type { TaskId } from "@plugins/tasks/plugins/task-ids/core";
import { decisionsList, type DecisionRow } from "../../core";
import {
  isDraftEmpty,
  useDecisionDrafts,
  type DecisionDraft,
} from "../internal/drafts";
import { useMarkDecisionSeen } from "../internal/use-mark-seen";
import { decisionDraftField, decisionPillField } from "../internal/row-fields";
import { DecisionCard, type AnsweredVia } from "./decision-card";
import { NewMark } from "./decision-state";
import { SubmitBar } from "./submit-bar";

// Markers scraped by codegen (data-views.generated.ts). Their views are
// authored in `config/tasks/decisions/tasks.decisions.panel-*.jsonc`.
const OPEN_VIEW = defineDataView("tasks.decisions.panel-open");
const CLOSED_VIEW = defineDataView("tasks.decisions.panel-closed");

const UNSCOPED = {
  reason:
    "one task's decisions (at most DECISIONS_PER_TASK_MAX), read in a panel in a transcript or on a page: a custom column would sort and filter nothing here",
} as const;

const openSource = liveDataSource(decisionsList, {
  surface: OPEN_VIEW,
  searchable: ["question", "label"],
  unscoped: UNSCOPED,
});
const closedSource = liveDataSource(decisionsList, {
  surface: CLOSED_VIEW,
  searchable: ["question", "label", "outcome"],
  unscoped: UNSCOPED,
});

/** What a task's decisions count, per derived tab. */
interface Counts {
  needs: number;
  fyi: number;
  /** Not closed: Needs you, Answered and FYI. */
  open: number;
  closed: number;
}

/** A side pane showing the panel's decisions instead of the panel itself. */
export interface DecisionsBeside {
  /** The side pane is open: the panel folds to its header. */
  isOpen: boolean;
  /** Opens the side pane, or closes it while it is open. */
  toggle: LinkTarget;
}

/**
 * A task's decisions, as one panel — what the conversation tray (at the end
 * of the transcript) and the page block draw: a "N decisions need you" header that
 * folds the panel on click, with "Open in Decisions"; one row per open
 * decision (state dot, label, question, the drafted answer, the new mark),
 * each expanding inline into its {@link DecisionCard}, answered in place with
 * the same drafts as the inbox; a collapsed "N closed" row whose lines (label,
 * outcome) expand into the decision and its thread; and the SubmitBar scoped
 * to the task.
 *
 * `whenSettled`: `"hide"` draws nothing while no decision waits on the user
 * — none in Needs you or FYI (the tray: nothing to answer; an Answered one waits
 * on the agent); `"show"` draws the panel whatever it holds (the page block).
 *
 * `beside`: the header's side-pane toggle (the tray's — the decisions shown
 * in a pane beside instead of in the transcript). While that pane is open
 * the panel is its header alone: the decisions are drawn once, beside.
 */
export function TaskDecisionsPanel({
  taskId,
  inboxLink,
  whenSettled,
  beside,
}: {
  taskId: TaskId;
  /** Where "Open in Decisions" goes: the inbox. */
  inboxLink: LinkTarget;
  whenSettled: "hide" | "show";
  beside?: DecisionsBeside;
}): ReactElement | null {
  const counts = useTaskDecisionCounts(taskId);
  const collapsible = useCollapsible({
    defaultOpen: true,
    keep: `decisions.panel:${taskId}`,
  });
  if (counts.status === "loading")
    return whenSettled === "hide" ? null : <Loading variant="rows" count={2} />;
  if (counts.status === "error") return <CountsError counts={counts} />;
  // Answered decisions wait on the agent: the tray stays away until the
  // agent hands one back (Needs you again) or closes it.
  if (whenSettled === "hide" && counts.data.needs + counts.data.fyi === 0)
    return null;
  const { triggerProps, contentProps } = collapsible;
  const shownBeside = beside?.isOpen === true;
  const open = collapsible.open && !shownBeside;
  return (
    <Text as="div" variant="caption">
      <Clip
        className="rounded-md border border-border bg-muted/30"
        data-testid="decisions-panel"
      >
        <Line className="gap-sm px-md py-sm">
          {shownBeside ? (
            // Shown beside: nothing to fold here, the header only says what waits.
            <Fill as="span" data-testid="decisions-panel-header">
              <HeaderWords counts={counts.data} />
              <span className="text-muted-foreground"> · shown beside</span>
            </Fill>
          ) : (
            <Line
              as="button"
              {...triggerProps}
              data-testid="decisions-panel-header"
              className={cn(
                fillClasses("x"),
                "gap-sm text-left hover:bg-foreground/[0.03]",
              )}
            >
              <CollapsibleChevron
                open={open}
                className={cn("size-4 text-muted-foreground", rigidClass())}
              />
              <Fill as="span">
                <HeaderWords counts={counts.data} />
              </Fill>
            </Line>
          )}
          <Button variant="ghost" {...activationProps(inboxLink)}>
            Open in Decisions
          </Button>
          {beside === undefined ? null : (
            <IconButton
              icon={shownBeside ? navIcons.sidePaneClose : navIcons.sidePane}
              label={shownBeside ? "Close the side pane" : "Open beside"}
              aria-pressed={shownBeside}
              data-testid="decisions-panel-beside"
              {...linkProps(beside.toggle)}
            />
          )}
        </Line>
        {shownBeside ? null : (
          <FoldMotion {...contentProps}>
            {/* Never a scroller of its own: both hosts (the transcript, a
                page) scroll, and a capped box inside them trapped the wheel
                and hid the end of a long decision under the composer. */}
            <div className="border-t border-border/60 bg-background/40">
              <TaskDecisionsBody taskId={taskId} closed={counts.data.closed} />
            </div>
          </FoldMotion>
        )}
      </Clip>
    </Text>
  );
}

/**
 * A task's decisions with no frame of their own — what a pane draws (the
 * tray's side pane): the open ones, the "N closed" row, the Submit scoped to
 * the task.
 */
export function TaskDecisions({ taskId }: { taskId: TaskId }): ReactElement {
  const counts = useTaskDecisionCounts(taskId);
  if (counts.status === "loading") return <Loading variant="rows" count={2} />;
  if (counts.status === "error") return <CountsError counts={counts} />;
  return (
    <Text as="div" variant="caption">
      <TaskDecisionsBody taskId={taskId} closed={counts.data.closed} />
    </Text>
  );
}

/** The open decisions, the closed row, the Submit: the panel's and the pane's body. */
function TaskDecisionsBody({
  taskId,
  closed,
}: {
  taskId: TaskId;
  closed: number;
}): ReactElement {
  // Where its Submit's ⌘↵ belongs (a box of no layout).
  const root = useRef<HTMLDivElement | null>(null);
  return (
    <div ref={root} className="contents">
      <OpenDecisions taskId={taskId} />
      {closed > 0 ? <ClosedDecisions taskId={taskId} count={closed} /> : null}
      <SubmitBar taskId={taskId} region={root} />
    </div>
  );
}

/** Every tab's count for this task, one grouping (the SubmitBar's own read). */
function useTaskDecisionCounts(taskId: TaskId): ResourceResult<Counts> {
  const groups = useLive(decisionsList, { groupBy: "tab", where: { taskId } });
  return mapResource(groups, (data) => {
    const countOf = (tab: string) =>
      data.find((g) => g.value === tab)?.count ?? 0;
    return {
      needs: countOf("needs"),
      fyi: countOf("fyi"),
      open: countOf("needs") + countOf("answered") + countOf("fyi"),
      closed: countOf("closed"),
    };
  });
}

/** The counts' read failing, said where the decisions would be. */
function CountsError({
  counts,
}: {
  counts: Extract<ResourceResult<Counts>, { status: "error" }>;
}): ReactElement {
  return (
    <ResourceErrorInline
      variant="block"
      subject="this agent's decisions"
      error={counts.error}
      refetch={counts.refetch}
    />
  );
}

/** "2 decisions need you", "1 open decision", "No open decision". */
function HeaderWords({ counts }: { counts: Counts }): ReactElement {
  if (counts.needs > 0)
    return (
      <>
        <span className="font-medium">{counts.needs}</span>
        {counts.needs === 1 ? " decision needs you" : " decisions need you"}
      </>
    );
  return (
    <span className="text-muted-foreground">
      {counts.open === 0
        ? "No open decision"
        : counts.open === 1
          ? "1 open decision, nothing needs you"
          : `${counts.open} open decisions, nothing needs you`}
    </span>
  );
}

/** The hosted DataViews draw no band: the panel's header is theirs. */
function BodyOnly({ body }: HostedToolbarParts): ReactElement {
  return <>{body}</>;
}
const HOSTED = { kind: "hosted", frame: BodyOnly } as const;

/**
 * A row's label before its title: "D3 Cache the HTML?". One inline run, so it
 * truncates as the row's title: a `<Text>` here would be a truncating block
 * of its own (the single-line row's leaf) and push the title under it.
 */
function Labelled({
  label,
  text,
}: {
  label: string;
  text: string;
}): ReactElement {
  return (
    <>
      <span
        className={cn(useTextVariantClass("code"), "text-muted-foreground")}
      >
        {label}
      </span>{" "}
      {text}
    </>
  );
}

// What the panel never prints: the task is the panel's, the tab its rows' scope.
const HIDDEN = {
  taskTitle: { visible: false },
  taskId: { visible: false },
  tab: { visible: false },
  state: { visible: false },
  label: { visible: false },
  fromDecisionId: { visible: false },
  openedAt: { visible: false },
  updatedAt: { visible: false },
  closedAt: { visible: false },
  pendingQuestions: { visible: false },
  unconsumedAnswers: { visible: false },
} as const;

const openOverrides = fieldOverrides(decisionsList, {
  ...HIDDEN,
  question: {
    primary: true,
    cell: (r) => <Labelled label={r.label} text={r.question} />,
  },
  outcome: { visible: false },
  isNew: { cell: (r) => (r.isNew ? <NewMark /> : null) },
});

const closedOverrides = fieldOverrides(decisionsList, {
  ...HIDDEN,
  question: { visible: false },
  outcome: {
    primary: true,
    cell: (r) => {
      // The record's CHECK: a closed decision holds its outcome.
      if (r.outcome === null)
        throw new Error(`decision ${r.id}: closed without an outcome`);
      return <Labelled label={r.label} text={r.outcome} />;
    },
  },
  isNew: { visible: false },
});

const OPEN_PLACE = {
  pill: "lead",
  isNew: "afterTitle",
  draft: "trail",
} as const;

const CLOSED_PLACE = { pill: "lead" } as const;

/**
 * A decision expanded in place under its row: marked seen while shown,
 * answered with its draft while it is answerable (the card's own rule — never
 * a closed one). The row stays its heading: `under` is what the row prints.
 */
function ShownDecision({
  decision,
  under,
  onAnswered,
  autoFocusNote = false,
}: {
  decision: DecisionRow;
  under: "question" | "outcome";
  /** Answered (a pick, Enter in the note, Got it / Close): open the next decision. */
  onAnswered?: (via: AnsweredVia) => void;
  autoFocusNote?: boolean;
}): ReactElement {
  // What was new when it opened stays marked while it is shown.
  const [seenBefore] = useState(decision.seenAt);
  useMarkDecisionSeen(decision);
  const draft = useDecisionDrafts().part(decision.id);
  return (
    <DecisionCard
      decision={decision}
      seenBefore={seenBefore}
      draft={draft}
      under={under}
      onAnswered={onAnswered}
      autoFocusNote={autoFocusNote}
    />
  );
}

// An open row prints its question, a closed row its outcome (the overrides
// above). `fold`: an open row and its card are one block, the row its heading.
const CLOSED_LIST_OPTIONS = {
  list: {
    detail: (r: DecisionRow) => (
      <ShownDecision key={r.id} decision={r} under="outcome" />
    ),
    detailOnActivate: true,
    frame: "fold",
    // One decision open at a time: opening one folds the one read before.
    detailExclusive: true,
    lines: 1,
  },
} as const;

/**
 * Where an open decision stands in the queue of what the user still has to
 * answer (`ListDetailControls.openNext`'s rank): an undrafted Needs you first,
 * then an undrafted FYI (it waits for its Got it); a drafted one or an Answered one
 * is skipped — nothing is asked of the user there.
 */
function awaitingRank(
  row: DecisionRow,
  drafts: Readonly<Record<string, DecisionDraft>>,
): number | null {
  const draft = drafts[row.id];
  if (draft !== undefined && !isDraftEmpty(draft)) return null;
  if (row.tab === "needs") return 0;
  if (row.tab === "fyi") return 1;
  return null;
}

/** The task's open decisions — Needs you first, then Answered and FYI. */
function OpenDecisions({ taskId }: { taskId: TaskId }): ReactElement {
  const { drafts } = useDecisionDrafts();
  const fields = useMemo(
    () => [decisionPillField, decisionDraftField(drafts)],
    [drafts],
  );
  const source = useMemo(
    () => openSource.scoped({ where: { taskId, tab: { ne: "closed" } } }),
    [taskId],
  );
  // The decision moved on to from the previous one's note (Enter): its note
  // takes focus as it opens, so answering runs on from the keyboard.
  const [movedTo, setMovedTo] = useState<string | null>(null);
  const viewOptions = useMemo(
    () =>
      ({
        list: {
          detail: (
            r: DecisionRow,
            controls: ListDetailControls<DecisionRow>,
          ) => (
            <ShownDecision
              key={r.id}
              decision={r}
              under="question"
              autoFocusNote={r.id === movedTo}
              // Answered: on to the next decision that still needs the user
              // — a pick, Enter and Got it alike.
              onAnswered={(via) => {
                const next = controls.openNext((row) =>
                  awaitingRank(row, drafts),
                );
                setMovedTo(via === "note" ? next : null);
              }}
            />
          ),
          detailOnActivate: true,
          frame: "fold",
          // One decision open at a time: opening one folds the one read before.
          detailExclusive: true,
          lines: 1,
        },
      }) as const,
    [movedTo, drafts],
  );
  return (
    <DataView<DecisionRow>
      source={source}
      overrides={openOverrides}
      extraFields={fields}
      recipe="inbox"
      place={OPEN_PLACE}
      views={["list"]}
      viewOptions={viewOptions}
      toolbar={HOSTED}
      density="compact"
      emptyState={<>Nothing open.</>}
    />
  );
}

/** The task's closed decisions behind one "N closed" row; each line its outcome. */
function ClosedDecisions({
  taskId,
  count,
}: {
  taskId: TaskId;
  count: number;
}): ReactElement {
  const { open, triggerProps, contentProps } = useCollapsible({
    keep: `decisions.panel-closed:${taskId}`,
  });
  const source = useMemo(
    () => closedSource.scoped({ where: { taskId, tab: "closed" } }),
    [taskId],
  );
  return (
    <>
      <Line
        as="button"
        {...triggerProps}
        // A row of the panel's width (its parent is a block, not a flex row).
        className="w-full gap-sm part-at-text py-sm text-left text-muted-foreground hover:bg-foreground/[0.03]"
      >
        <CollapsibleChevron
          open={open}
          className={cn("size-4", rigidClass())}
        />
        <span>{`${count} closed`}</span>
      </Line>
      <FoldMotion {...contentProps}>
        <DataView<DecisionRow>
          source={source}
          overrides={closedOverrides}
          extraFields={CLOSED_FIELDS}
          recipe="inbox"
          place={CLOSED_PLACE}
          views={["list"]}
          viewOptions={CLOSED_LIST_OPTIONS}
          toolbar={HOSTED}
          density="compact"
          emptyState={<>Nothing closed.</>}
        />
      </FoldMotion>
    </>
  );
}

const CLOSED_FIELDS = [decisionPillField];
