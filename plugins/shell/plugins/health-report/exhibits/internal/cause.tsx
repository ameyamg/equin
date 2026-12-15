import { symbol } from "@plugins/ui/plugins/icons/core";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import {
  explainedView,
  explanationOf,
  mergeDot,
  ownFailure,
  verdictOf,
  type CauseTimeline,
  type HealthOutage,
  type HealthStatus,
} from "../../core";
import { DotFace } from "../../web/components/health-report-button";
import { CauseLineView, HealthLineView } from "../../web/components/health-row";
import { BUTTON_TINT_CLASS } from "../../web/internal/tone";

const MINUTE = 60_000;
const NOW = Date.now();
const WENT_OFFLINE = NOW - 12 * MINUTE;

/** A stand-in for the internet plugin's cause: the report knows none. */
function offline(outages: readonly HealthOutage[]): CauseTimeline {
  return {
    id: "internet",
    label: "Offline",
    icon: symbol("wifi-off"),
    outages: { state: "ready", outages },
  };
}

const unreachable = (summary: string, at: number): HealthStatus => ({
  state: "critical",
  summary,
  causedBy: { cause: "internet", at },
});

const ROWS: ReadonlyArray<{ title: string; status: HealthStatus }> = [
  { title: "Connection", status: { state: "ok", summary: "Connected" } },
  {
    title: "GitHub events",
    status: unreachable(
      "Not reached since the forwarder dropped",
      NOW - 11 * MINUTE,
    ),
  },
  {
    title: "site.example.com",
    status: unreachable("Unreachable", NOW - 10 * MINUTE),
  },
  {
    title: "Updates",
    status: unreachable("Couldn't fetch upstream", NOW - 9 * MINUTE),
  },
  {
    title: "Billing",
    status: unreachable("2 meters couldn't be read", NOW - 4 * MINUTE),
  },
  {
    title: "Email",
    status: {
      state: "critical",
      summary: "Resend refused the key (401)",
      causedBy: ownFailure,
    },
  },
];

const SCENARIOS: ReadonlyArray<{ name: string; causes: CauseTimeline[] }> = [
  { name: "No cause declared (before)", causes: [] },
  { name: "Offline, ongoing", causes: [offline([{ from: WENT_OFFLINE }])] },
  {
    name: "Back online, rows not rechecked yet",
    causes: [offline([{ from: WENT_OFFLINE, to: NOW - 2 * MINUTE }])],
  },
];

/** One scenario: the dot as the action bar draws it, the verdict, then the report's lines. */
function Scenario({ causes }: { causes: CauseTimeline[] }) {
  const statuses = ROWS.map((r) => r.status);
  const dot = mergeDot(statuses, causes);
  const tint =
    dot.state === "attention" || dot.state === "critical"
      ? BUTTON_TINT_CLASS[dot.state]
      : undefined;
  const placed = ROWS.map((row) => ({
    row,
    explanation: explanationOf(row.status, causes),
  }));
  return (
    <Stack gap="xs">
      <Line className="gap-sm">
        <Button variant="ghost" shape="pill" aspect="text" className={tint}>
          <DotFace view={dot} ring={null} />
        </Button>
        <Text variant="label">{verdictOf(statuses, causes)}</Text>
      </Line>
      <Stack gap="2xs">
        {dot.causes.map((cause) => (
          <CauseLineView key={cause.id} cause={cause}>
            {placed
              .filter(
                (p) =>
                  p.explanation.kind === "explained" &&
                  p.explanation.cause.id === cause.id,
              )
              .map(({ row }) => (
                <HealthLineView
                  key={row.title}
                  title={row.title}
                  status={explainedView(row.status)}
                />
              ))}
          </CauseLineView>
        ))}
        {placed
          .filter((p) => p.explanation.kind !== "explained")
          .map(({ row }) => (
            <HealthLineView
              key={row.title}
              title={row.title}
              status={row.status}
            />
          ))}
      </Stack>
    </Stack>
  );
}

/**
 * The cause fold, seen without the real internet plugin: the same rows under
 * no cause, an ongoing outage and a past one — drawn through the report's own
 * dot face, cause line and row line, over the real `mergeDot`.
 */
export default function CauseExhibit() {
  return (
    <Stack gap="lg">
      {SCENARIOS.map(({ name, causes }) => (
        <Stack key={name} gap="2xs">
          <Text variant="caption" tone="muted">
            {name}
          </Text>
          <Scenario causes={causes} />
        </Stack>
      ))}
    </Stack>
  );
}
