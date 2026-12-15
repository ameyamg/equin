import { Fragment, useMemo } from "react";
import {
  renderAsContribution,
  slotLayoutItems,
  useSlotLayout,
  type SlotLayoutEntry,
  type SlotLayoutNode,
} from "@plugins/primitives/plugins/slot-render/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { ResourceErrorInline } from "@plugins/network/plugins/live/plugins/live-state/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { ControlSizeProvider } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import type { SealContributions } from "@plugins/framework/plugins/web-sdk/core";
import {
  explanationOf,
  mergeDot,
  placeRows,
  verdictOf,
  type CauseTimeline,
  type HealthReportRow,
  type HealthStatus,
  type ReportedStatus,
  viewOf,
} from "../../core";
import { HealthReport } from "../slots";
import {
  causeTimelinesOf,
  HealthStore,
  reportedStatusesOf,
  setItemId,
  type HealthReportState,
} from "../internal/store";
import { HealthDot } from "./health-dot";
import {
  CauseLineView,
  InfoRowView,
  MoreRowsView,
  StatusRowView,
  type StatusLine,
} from "./health-row";

type SealedRow = SealContributions<HealthReportRow>;
type SealedInfoRow = Extract<SealedRow, { kind: "info" }>;

/**
 * One line of the report, as `placeRows` arranges it: an info row, a status
 * line — a row set already expanded into its items, so each item is placed as
 * an ordinary row — or a node the layout places among them (a divider, a
 * header group), drawn by its node type around its member lines.
 */
type ReportLine =
  | { kind: "info"; id: string; row: SealedInfoRow }
  | { kind: "status"; id: string; line: StatusLine }
  | {
      kind: "node";
      id: string;
      node: SlotLayoutNode<SealedRow>;
      members: ReportLine[];
    };

function statusLine(line: StatusLine): ReportLine {
  return { kind: "status", id: line.id, line };
}

/** One row's lines: itself, or a row set's items (its placeholder while it has none). */
function lineOf(row: SealedRow, state: HealthReportState): ReportLine[] {
  switch (row.kind) {
    case "info":
      return [{ kind: "info", id: row.id, row }];
    case "status":
      return [statusLine({ kind: "status", id: row.id, row })];
    case "set": {
      const items = state.sets[row.id];
      if (items === undefined)
        return [statusLine({ kind: "set-placeholder", id: row.id, row })];
      return items.map((item) =>
        statusLine({
          kind: "set-item",
          id: setItemId(row.id, item.key),
          row,
          rowKey: item.key,
          title: item.title,
        }),
      );
    }
  }
}

/**
 * The layout's entries as report lines, each with whether it sits in the
 * layout's overflow. An `overflow` node is not drawn itself: its members are
 * the report's "more" rows, behind the chevron. Every other node (a divider,
 * a header group) is a line of its own, drawn by its node type in its place —
 * never dropped; a container left with no member line (every row `absent`)
 * has nothing to group and is left out.
 */
function placedLines(
  entries: readonly SlotLayoutEntry<SealedRow>[],
  state: HealthReportState,
  overflow: boolean,
): { row: ReportLine; overflow: boolean }[] {
  const statusOf = (line: ReportLine) =>
    line.kind === "status" ? state.statuses[line.id] : undefined;
  return entries.flatMap((entry) => {
    if (entry.kind === "item") {
      // An `absent` row has nothing to say here: it is not drawn at all.
      return lineOf(entry.contribution, state)
        .filter((line) => statusOf(line)?.state !== "absent")
        .map((line) => ({ row: line, overflow }));
    }
    if (entry.overflow) return placedLines(entry.members, state, true);
    const members = placedLines(entry.members, state, overflow).map(
      (m) => m.row,
    );
    if (entry.container && members.length === 0) return [];
    return [
      {
        row: { kind: "node", id: entry.key, node: entry, members },
        overflow,
      },
    ];
  });
}

/**
 * One row, drawn by the report but rendered AS its contribution: inside the
 * slot's item middlewares and box (`renderAsContribution`) — so a crashing
 * contributor leaves the rest readable, and an element pick on the row names
 * the plugin that contributed it rather than the report. A node line is drawn
 * by its node type, its member lines inside it.
 */
function ContributedRow({
  line,
  statuses,
}: {
  line: ReportLine;
  statuses: Readonly<Record<string, ReportedStatus>>;
}) {
  if (line.kind === "node") {
    return line.node.render({
      orientation: "vertical",
      children: line.members.map((member) => (
        <Fragment key={member.id}>
          <ContributedRow line={member} statuses={statuses} />
        </Fragment>
      )),
    });
  }
  return line.kind === "status"
    ? renderAsContribution(
        HealthReport.Row,
        line.line.row,
        <StatusRowView line={line.line} status={statuses[line.id]} />,
      )
    : renderAsContribution(
        HealthReport.Row,
        line.row,
        <InfoRowView row={line.row} useInfo={line.row.useInfo} />,
      );
}

/**
 * The report: a header with the merged dot and the verdict, then the rows as a
 * plain list in the slot's layout order, never by status — and the rows the
 * layout puts in its overflow behind a "v" at the end, except one that stands
 * out (needs a look, worth knowing), which joins the list (`placeRows`).
 * No footer:
 * a row that has a pane to point at does so through its own `actions`, so the
 * report never names a contributor.
 *
 * Mounted only while the popover is open, which is what keeps an info row's
 * `useInfo` from running while nobody is looking.
 *
 * While the rows' layout order is not known yet the whole report — verdict
 * included, since it derives from the rows — is a loading state, never the
 * rows in raw registration order (which would show hidden rows and then jump).
 */
/**
 * The report's header strip — the merged dot and the verdict — drawn in the
 * popover's own `header` slot (sticky, its rule across the panel, its text on
 * the panel's text rail). Always drawn (the slot's strip is there either way):
 * over the ordered rows once their order is known, else over every status the
 * probes have published — the same set, since one probe is mounted per
 * contributed row, which is what the button's dot merges too.
 */
export function HealthReportHeader() {
  const layout = useSlotLayout(HealthReport.Row);
  const state = HealthStore.useStore();
  const known =
    layout.status === "ready"
      ? layout.data
      : layout.status === "error"
        ? layout.stale
        : undefined;
  // The rows as a set (their statuses merge into one verdict): the layout's
  // nodes place nothing here.
  const rows = useMemo(
    () => (known === undefined ? undefined : slotLayoutItems(known)),
    [known],
  );
  const statusList =
    rows === undefined
      ? Object.values(state.statuses)
      : rows.flatMap((row) =>
          row.kind === "info" ? [] : reportedStatusesOf(state, row),
        );
  const causes = HealthReport.Cause.useContributions();
  const timelines = causeTimelinesOf(state, causes);
  // The same dot as the action bar's: an ambient row (the machine busy) is
  // shown as it is in its own row and named by the verdict, but never
  // colours the dot — here or in the bar; a failure its cause explains
  // neither colours nor counts.
  const merged = mergeDot(statusList, timelines);
  const verdict = verdictOf(statusList, timelines);
  return (
    <Line className="gap-sm">
      <ControlSizeProvider size="lg">
        <HealthDot
          level={merged.state}
          pulsing={merged.pending || merged.transitioning}
        />
      </ControlSizeProvider>
      <Fill>
        <Text variant="label" className="font-semibold" title={verdict}>
          {verdict}
        </Text>
      </Fill>
    </Line>
  );
}

export function HealthReportPanel() {
  const placement = useSlotLayout(HealthReport.Row);
  switch (placement.status) {
    case "loading":
      return <Loading variant="rows" count={4} />;
    case "error":
      return placement.stale === undefined ? (
        <ResourceErrorInline
          error={placement.error}
          refetch={placement.refetch}
          variant="block"
          subject="the health report"
        />
      ) : (
        <HealthReportPanelReady layout={placement.stale} />
      );
    case "ready":
      return <HealthReportPanelReady layout={placement.data} />;
  }
}

/** Every status line, nodes' members included. */
function statusLinesIn(lines: readonly ReportLine[]): ReportLine[] {
  return lines.flatMap((line) =>
    line.kind === "node" ? statusLinesIn(line.members) : [line],
  );
}

/**
 * The lines with every one in `explained` taken out, nodes' members included;
 * a container left with no member (all of them explained) goes with them.
 */
function withoutExplained<L extends { row: ReportLine }>(
  lines: readonly L[],
  explained: ReadonlySet<string>,
): L[] {
  const strip = (line: ReportLine): ReportLine | null => {
    if (line.kind !== "node") return explained.has(line.id) ? null : line;
    const members = line.members.flatMap((m) => strip(m) ?? []);
    if (line.node.container && line.members.length > 0 && members.length === 0)
      return null;
    return { ...line, members };
  };
  return lines.flatMap((entry) => {
    const row = strip(entry.row);
    return row === null ? [] : [{ ...entry, row }];
  });
}

/**
 * Where each failure a cause explains goes: under its cause, in layout order,
 * drawn grey (`explainedView`) — out of its own place in the list.
 */
function explainedLines(
  lines: readonly ReportLine[],
  statuses: Readonly<Record<string, ReportedStatus>>,
  timelines: readonly CauseTimeline[],
): Map<string, ReportLine[]> {
  const byCause = new Map<string, ReportLine[]>();
  for (const line of statusLinesIn(lines)) {
    const explanation = explanationOf(statuses[line.id], timelines);
    if (explanation.kind !== "explained") continue;
    const under = byCause.get(explanation.cause.id) ?? [];
    under.push(line);
    byCause.set(explanation.cause.id, under);
  }
  return byCause;
}

/** The report once its rows' layout is known — see {@link HealthReportPanel}. */
function HealthReportPanelReady({
  layout,
}: {
  layout: readonly SlotLayoutEntry<SealedRow>[];
}) {
  const state = HealthStore.useStore();
  const causes = HealthReport.Cause.useContributions();
  const timelines = causeTimelinesOf(state, causes);
  const placed = placedLines(layout, state, false);
  const byCause = explainedLines(
    placed.map((p) => p.row),
    state.statuses,
    timelines,
  );
  const explainedIds = new Set(
    [...byCause.values()].flat().map((line) => line.id),
  );
  // An explained failure is drawn grey, under its cause; one whose cause is
  // not known yet is drawn not known yet, as the dot reads it.
  const statuses: Record<string, HealthStatus> = {};
  for (const [id, status] of Object.entries(state.statuses))
    statuses[id] = viewOf(status, explanationOf(status, timelines));
  const statusOf = (line: ReportLine) =>
    line.kind === "status" ? statuses[line.id] : undefined;
  const lines = withoutExplained(placed, explainedIds);
  const { shown, tucked } = placeRows(lines, statusOf);
  const active = mergeDot(
    statusLinesIn(placed.map((p) => p.row)).map((l) => state.statuses[l.id]),
    timelines,
  ).causes;

  return (
    <>
      {active.length + shown.length + tucked.length > 0 ? (
        <Stack gap="2xs">
          {active.map((cause) => {
            const under = byCause.get(cause.id) ?? [];
            return (
              <CauseLineView key={`cause:${cause.id}`} cause={cause}>
                {under.length === 0
                  ? undefined
                  : under.map((line) => (
                      <ContributedRow
                        key={line.id}
                        line={line}
                        statuses={statuses}
                      />
                    ))}
              </CauseLineView>
            );
          })}
          {/* Not a DataView: these are slot contributions — a handful at
              most — in the slot's layout order, inside a transient popover. */}
          {shown.map((line) => (
            <ContributedRow key={line.id} line={line} statuses={statuses} />
          ))}
          {tucked.length > 0 ? (
            <MoreRowsView count={tucked.length}>
              {tucked.map((line) => (
                <ContributedRow key={line.id} line={line} statuses={statuses} />
              ))}
            </MoreRowsView>
          ) : null}
        </Stack>
      ) : null}
    </>
  );
}
