import type { Report } from "@plugins/reports/core";
import { Inline } from "@plugins/primitives/plugins/css/plugins/inline/web";
import { Badge } from "@plugins/primitives/plugins/css/plugins/badge/web";
import { clientInWords, OpRatePayloadSchema } from "../../core";

// One-line call-rate summary for the Debug → Reports list, e.g.
// "`sub reports.list:rows` ×1912 — usually ≤249 (steady window)", or, judged on
// the warm-up bar, "… ×6204 — warm-up threshold 5000". The op (`kind:label`)
// renders as a mono chip; the per-window call count and its bar trail, then
// the busiest client ("— mostly automated browser (e2e:surface-shots) ×98").
export function OpRateSummary({ report }: { report: Report }) {
  const parsed = OpRatePayloadSchema.safeParse(report.data);
  if (!parsed.success) return <>{report.message}</>;
  const d = parsed.data;
  // The busiest client (byClient is busiest first): whose calls they mostly were.
  const top = d.byClient?.[0];

  return (
    <Inline gap="xs">
      <Badge variant="attention" mono>
        {d.kind}:{d.label}
      </Badge>
      <span>×{d.callsInWindow}</span>
      {d.baseline ? (
        <span>
          — usually ≤{d.baseline.usualCalls}{" "}
          {d.baseline.over === "hour"
            ? "per hour (this hour so far)"
            : `(${d.baseline.over} window)`}
        </span>
      ) : (
        <span>— warm-up threshold {d.threshold}</span>
      )}
      {top && (
        <span>
          — mostly {clientInWords(top)} ×{top.calls}
        </span>
      )}
    </Inline>
  );
}
