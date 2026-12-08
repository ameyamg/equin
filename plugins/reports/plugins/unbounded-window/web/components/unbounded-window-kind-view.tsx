import type { Report } from "@plugins/reports/core";
import { Inline } from "@plugins/primitives/plugins/css/plugins/inline/web";
import { Badge } from "@plugins/primitives/plugins/css/plugins/badge/web";
import { UnboundedWindowPayloadSchema } from "@plugins/reports/plugins/unbounded-window/core";

// One-line Debug → Reports summary for the unbounded-window kind: how many
// rows the list drew, which list, and the scroller that grew.
export function UnboundedWindowKindView({ report }: { report: Report }) {
  const parsed = UnboundedWindowPayloadSchema.safeParse(report.data);
  if (!parsed.success) return <>{report.message}</>;
  const d = parsed.data;

  return (
    <Inline gap="xs">
      <Badge variant="attention" mono>
        {d.rows}/{d.items} rows
      </Badge>
      <span className="truncate" title={d.originPath ?? d.origin}>
        {d.region ?? d.origin ?? "windowed list"}
      </span>
      <span className="text-muted-foreground truncate" title={d.message}>
        {d.scroller}
      </span>
    </Inline>
  );
}
