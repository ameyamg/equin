import type { Report } from "@plugins/reports/core";
import { Inline } from "@plugins/primitives/plugins/css/plugins/inline/web";
import { Badge } from "@plugins/primitives/plugins/css/plugins/badge/web";
import { PushedFoldWriteHotPayloadSchema } from "../../core";

// One-line Debug → Reports summary: the side table, then the sets folding it.
export function WriteHotKindView({ report }: { report: Report }) {
  const parsed = PushedFoldWriteHotPayloadSchema.safeParse(report.data);
  if (!parsed.success) return <>{report.message}</>;
  const d = parsed.data;
  return (
    <Inline gap="xs">
      <Badge variant="attention" mono>
        {d.table}
      </Badge>
      <span>
        &gt; {d.budget} writes / {Math.round(d.windowMs / 60_000)} min ·{" "}
        {d.collections.join(", ")}
      </span>
    </Inline>
  );
}
