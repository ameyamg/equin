import type { Report } from "@plugins/reports/core";
import { Inline } from "@plugins/primitives/plugins/css/plugins/inline/web";
import { Badge } from "@plugins/primitives/plugins/css/plugins/badge/web";
import { RestartCostPayloadSchema } from "../../core";

// One-line restart-cost summary for the Debug → Reports list, e.g.
// "`loader prototypes.list` — 4.1s per restart × 52 restarts (#2 on 2026-12-02)".
export function RestartCostSummary({ report }: { report: Report }) {
  const parsed = RestartCostPayloadSchema.safeParse(report.data);
  if (!parsed.success) return <>{report.message}</>;
  const d = parsed.data;
  if (d.measure === "recovery")
    return (
      <Inline gap="xs">
        <Badge variant="attention">tabs live again</Badge>
        <span>
          — {d.slowRestarts} of {d.measuredRestarts} restarts slow, slowest{" "}
          {(d.maxMs / 1000).toFixed(1)}s, median {(d.p50Ms / 1000).toFixed(1)}s
        </span>
        <span className="text-muted-foreground">(on {d.day})</span>
      </Inline>
    );
  return (
    <Inline gap="xs">
      <Badge variant="attention" mono>
        {d.op}
      </Badge>
      <span>
        — {(d.perRestartMs / 1000).toFixed(1)}s per restart × {d.restarts}{" "}
        restarts
      </span>
      <span className="text-muted-foreground">
        (#{d.rank} on {d.day})
      </span>
    </Inline>
  );
}
