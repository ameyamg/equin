import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import {
  STATUS_TONE_FILL,
  STATUS_TONE_TEXT,
} from "@plugins/primitives/plugins/css/plugins/status-dot/web";
import { growClass } from "@plugins/primitives/plugins/css/plugins/grow/web";
import { Halo } from "@plugins/primitives/plugins/css/plugins/halo/web";
import { useNow } from "@plugins/primitives/plugins/relative-time/web";
import { formatDuration } from "@plugins/fields/plugins/duration/core";
import { formatWhen } from "../internal/format";
import { isActive, type JobListRow } from "../internal/job-rows";
import { STATUS_META } from "../internal/status";
import { DetailSection } from "./detail-kit";
import type { LinkTarget } from "@plugins/primitives/plugins/link-gesture/core";
import { activationProps } from "@plugins/primitives/plugins/link-gesture/web";

/**
 * "Recent runs of this job": every row of the same job — its recorded runs
 * oldest → newest, then whatever is in flight — as small bars, height by the
 * square root of the duration (so one long run does not flatten the rest),
 * coloured by outcome; in-flight rows striped. A bar links to its row.
 */
export function RunStrip({
  rows,
  current,
  runTarget,
}: {
  /** Every Jobs row of this job name. */
  rows: readonly JobListRow[];
  current: string;
  runTarget: (key: string) => LinkTarget;
}) {
  const now = useNow(10_000);
  const done = rows
    .filter((r) => r.kind === "run")
    .sort((a, b) => a.when.getTime() - b.when.getTime());
  const inFlight = rows.filter((r) => isActive(r));
  const bars = [...done, ...inFlight];
  const maxMs = Math.max(1, ...bars.map((r) => r.durationMs ?? 0));
  const failed = done.filter((r) => r.status === "failed").length;
  const lastSuccess = done.filter((r) => r.status === "succeeded").at(-1);
  return (
    <DetailSection label="Recent runs of this job" count="oldest → newest">
      <Stack gap="sm">
        {/* eslint-disable-next-line layout/no-adhoc-layout -- a bar chart's baseline: bars stand on the bottom edge (items-end), each height a runtime percentage */}
        <div className="flex h-14 items-end rounded-md border border-border bg-muted px-xs pt-xs">
          {bars.map((r) => {
            const height =
              r.durationMs === null
                ? 30
                : Math.max(8, Math.sqrt(r.durationMs / maxMs) * 100);
            const meta = STATUS_META[r.status];
            const title = [
              meta.label,
              formatWhen(r.when, now),
              r.durationMs === null ? null : formatDuration(r.durationMs),
            ]
              .filter((s) => s !== null)
              .join(" · ");
            const isCurrent = r.key === current;
            // Every bar sits in two halos (css/halo): a 1px gap, then a 2px
            // ring the current bar wears (transparent on the others) — the
            // bar is 1–12px wide, with no inside to ring. Every bar holds
            // the same room, so opening another run moves nothing and the
            // focused bar is not remounted; the room is the bars' spacing.
            // The column is the bar's height plus that room — the bar's
            // share of what the strip leaves after the room, so the longest
            // run alone fills it. A Stack, so the halo filling it is a flex
            // item: in a block column the inline-level halo sat on a text
            // line's baseline, and a column shorter than a line drew its bar
            // below the strip.
            return (
              <Stack
                gap="none"
                key={r.key}
                style={{
                  height: `calc((100% - ${2 * RING_ROOM}px) * ${height / 100} + ${2 * RING_ROOM}px)`,
                }}
                className={cn(growClass(), "min-w-1.75 max-w-4.5")}
              >
                <Halo
                  spread={2}
                  shape="square"
                  className="size-full"
                  ringClassName={cn(
                    isCurrent ? "outline-foreground" : "outline-transparent",
                  )}
                >
                  <Halo
                    spread={1}
                    shape="square"
                    className={growClass()}
                    ringClassName={cn("outline-transparent")}
                  >
                    <button
                      type="button"
                      title={title}
                      aria-label={title}
                      aria-current={isCurrent ? "true" : undefined}
                      {...activationProps(runTarget(r.key))}
                      className={cn(
                        growClass(),
                        "rounded-t-sm opacity-80 hover:opacity-100",
                        isCurrent && "opacity-100",
                        isActive(r)
                          ? cn(STRIPED, STATUS_TONE_TEXT[meta.tone])
                          : STATUS_TONE_FILL[meta.tone],
                      )}
                    />
                  </Halo>
                </Halo>
              </Stack>
            );
          })}
        </div>
        <Cluster gap="md">
          <Stat value={String(done.length)} label="runs" />
          <Stat
            value={String(failed)}
            label="failed"
            tone={failed > 0 ? "destructive" : undefined}
          />
          <Stat value={String(inFlight.length)} label="in flight" />
          <Stat
            value={
              lastSuccess === undefined
                ? "never"
                : formatWhen(lastSuccess.when, now)
            }
            label="last success"
            valueFirst={false}
          />
        </Cluster>
      </Stack>
    </DetailSection>
  );
}

/** A bar's ring room on each side, in px: its two halos' spreads (a 1px gap,
 *  a 2px ring). */
const RING_ROOM = 3;

// In-flight bars: the status colour, striped so "not finished" reads apart
// from a finished bar of the same colour. The stripes are drawn in
// `currentColor`, which the bar takes from its tone (`STATUS_TONE_TEXT`), so
// they cannot wear a colour of their own.
const STRIPED =
  "bg-[repeating-linear-gradient(135deg,currentColor_0_3px,transparent_3px_6px)]";

function Stat({
  value,
  label,
  tone,
  valueFirst = true,
}: {
  value: string;
  label: string;
  tone?: "destructive";
  valueFirst?: boolean;
}) {
  const v = (
    <Text variant="caption" tone={tone ?? "strong"} className="tabular-nums">
      {value}
    </Text>
  );
  const l = (
    <Text variant="caption" tone="muted">
      {label}
    </Text>
  );
  return (
    <Cluster gap="xs">
      {valueFirst ? v : l}
      {valueFirst ? l : v}
    </Cluster>
  );
}
