import {
  Button,
  ControlSizeProvider,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { InlinePopover } from "@plugins/primitives/plugins/overlay/plugins/popover/web";
import {
  ActivityRing,
  type Activity,
  type ActivityState,
} from "@plugins/primitives/plugins/css/plugins/activity-ring/web";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { PanelActionRow } from "@plugins/primitives/plugins/action-presentation/web";
import {
  mergeDot,
  verdictOf,
  type DotMerge,
  type ReportedStatus,
} from "../../core";
import { HealthReport } from "../slots";
import {
  causeTimelinesOf,
  HealthStore,
  reportedStatusesOf,
} from "../internal/store";
import { BUTTON_TINT_CLASS } from "../internal/tone";
import { HealthDot } from "./health-dot";
import { HealthReportHeader, HealthReportPanel } from "./health-report-panel";
import { StatusProbes } from "./status-probes";

interface DotView extends DotMerge {
  verdict: string;
}

function sameView(a: DotView, b: DotView): boolean {
  return (
    a.state === b.state &&
    a.count === b.count &&
    a.transitioning === b.transitioning &&
    a.pending === b.pending &&
    a.verdict === b.verdict &&
    JSON.stringify(a.marks) === JSON.stringify(b.marks)
  );
}

/** The one ring for many activities: anything running spins it, else anything failed breaks it. */
function ringOf(activities: readonly Activity[]): ActivityState | null {
  if (activities.some((a) => a.state === "running")) return "running";
  if (activities.some((a) => a.state === "failed")) return "failed";
  return null;
}

/** The merged dot, read through a selector (re-renders only when it changes). */
function useDotView(): DotView {
  const rows = HealthReport.Row.useContributions();
  // Every row that can move the dot: status rows and row sets (each set's
  // items are read from the store, so they need no key here).
  const merged = rows.flatMap((row) =>
    row.kind === "info" ? [] : [{ kind: row.kind, id: row.id }],
  );
  const causes = HealthReport.Cause.useContributions();
  const idsKey = [
    ...merged.map((row) => `${row.kind}:${row.id}`),
    ...causes.map((cause) => `cause:${cause.id}:${cause.label}`),
  ].join("\n");
  return HealthStore.useSelector(
    (state): DotView => {
      const statuses: ReportedStatus[] = merged.flatMap((row) =>
        reportedStatusesOf(state, row),
      );
      const timelines = causeTimelinesOf(state, causes);
      return {
        ...mergeDot(statuses, timelines),
        verdict: verdictOf(statuses, timelines),
      };
    },
    [idsKey],
    sameView,
  );
}

/**
 * What the button shows inside its pill: the dot (ringed by the activities'
 * ring), the count while some row needs a look, then the marks (ambient
 * conditions, active causes).
 */
export function DotFace({
  view,
  ring,
}: {
  view: DotMerge;
  ring: ActivityState | null;
}) {
  const needsLook = view.state === "attention" || view.state === "critical";
  return (
    <>
      <ControlSizeProvider size="md">
        <ActivityRing state={ring}>
          <HealthDot
            halo
            level={view.state}
            pulsing={view.pending || view.transitioning}
          />
        </ActivityRing>
      </ControlSizeProvider>
      {needsLook ? (
        <span className="font-semibold tabular-nums">{view.count}</span>
      ) : null}
      {view.marks.map((mark) => (
        <Icon
          key={mark.id}
          icon={mark.icon}
          title={mark.label}
          className="size-4 text-muted-foreground"
        />
      ))}
    </>
  );
}

/**
 * The badge form: the dot alone, at the ambient size, only while it has
 * something to point out — a row needing a look (amber / red), something
 * worth knowing (grey), or background work (its ring) — and nothing while all
 * is well or not known yet. Not a control: the bar it stands in for is not
 * drawn, and the report opens from where the badge's host lists the bar.
 */
function HealthBadge({ activities }: { activities: readonly Activity[] }) {
  const view = useDotView();
  const ring = ringOf(activities);
  if (ring === null && (view.state === "ok" || view.state === "unknown"))
    return null;
  return (
    <span role="img" aria-label={view.verdict} title={view.verdict}>
      <ActivityRing state={ring}>
        <HealthDot
          halo
          level={view.state}
          pulsing={view.pending || view.transitioning}
        />
      </ActivityRing>
    </span>
  );
}

/**
 * The dot itself, and the popover it opens.
 *
 * Reads the merge through a selector, so the button re-renders only when what
 * it shows changes — not on every status a probe republishes.
 */
function HealthReportTrigger({
  activities,
  row,
}: {
  activities: readonly Activity[];
  /** A labelled row: the verdict written after the dot. */
  row: boolean;
}) {
  const view = useDotView();

  // Narrowed here, once: the tint map is keyed only by the two states that
  // need a look, and `needsLook` below is just its presence.
  const tint =
    view.state === "attention" || view.state === "critical"
      ? BUTTON_TINT_CLASS[view.state]
      : undefined;
  const needsLook = tint !== undefined;
  const marked = view.marks.length > 0;
  // The activity labels ride along in the tooltip / accessible name: the ring
  // alone says "something is running", the words say what.
  const label = [view.verdict, ...activities.map((a) => a.label)].join(" · ");

  return (
    <InlinePopover
      align="end"
      width="2xl"
      // The rows are padded pills; the header's verdict sits on their text.
      layout="rows"
      header={<HealthReportHeader />}
      // A row writes its verdict out: no tooltip repeating it.
      tooltip={row ? undefined : label}
      trigger={
        row ? (
          // A labelled row like every other action listed as one: the dot as
          // its glyph, the verdict as its label, the marks after it.
          <PanelActionRow
            data-health={view.state}
            icon={
              <ControlSizeProvider size="md">
                <ActivityRing state={ringOf(activities)}>
                  <HealthDot
                    halo
                    level={view.state}
                    pulsing={view.pending || view.transitioning}
                  />
                </ActivityRing>
              </ControlSizeProvider>
            }
            label={view.verdict}
            detail={
              view.marks.length > 0 ? (
                <>
                  {view.marks.map((mark) => (
                    <Icon
                      key={mark.id}
                      icon={mark.icon}
                      title={mark.label}
                      className="size-4 text-muted-foreground"
                    />
                  ))}
                </>
              ) : undefined
            }
          />
        ) : (
          <Button
            variant="ghost"
            shape="pill"
            aspect={needsLook || marked ? "text" : "icon"}
            aria-label={label}
            data-health={view.state}
            className={tint}
          >
            <DotFace view={view} ring={ringOf(activities)} />
          </Button>
        )
      }
    >
      <HealthReportPanel />
    </InlinePopover>
  );
}

/**
 * The health report's button: one dot merging every `HealthReport.Row`.
 *
 * - all ok → a green dot, nothing else;
 * - something worth knowing, nothing wrong (a new version waiting, a deploy
 *   under way) → a blue dot, pulsing while that work runs, no count;
 * - an ambient condition (the machine busy) → the dot keeps its colour, with
 *   the condition's small icons beside it (`mergeDot`);
 * - some rows need a look → an amber / red dot plus how many, in tinted figures;
 * - not known yet → a grey dot, pulsing, until every row has reported;
 * - the dot also pulses while a row is transitioning (reconnecting).
 *
 * Clicking opens the report. The button owns its own status store and mounts
 * one probe per status row, so the dot is coloured whether or not the report is
 * open — mount exactly one of these per page. Its density is the ambient
 * `ControlSize` of wherever it is placed.
 *
 * `activities` — background work the host wants shown with the dot (the
 * collapsed floating bar's build, …) — draws a ring around the dot and joins
 * the tooltip. The button names no source; the host gathers them.
 */
export function HealthReportButton({
  activities = [],
  form = "button",
}: {
  activities?: readonly Activity[];
  form?: "button" | "row" | "badge";
}) {
  return (
    <HealthStore.Provider>
      <StatusProbes />
      {form === "badge" ? (
        <HealthBadge activities={activities} />
      ) : (
        <HealthReportTrigger activities={activities} row={form === "row"} />
      )}
    </HealthStore.Provider>
  );
}
