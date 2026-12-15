import type { Report } from "@plugins/reports/core";
import { Inline } from "@plugins/primitives/plugins/css/plugins/inline/web";
import { Badge } from "@plugins/primitives/plugins/css/plugins/badge/web";
import { ScrollAnchorMovedPayloadSchema } from "@plugins/reports/plugins/scroll-anchor-moved/core";

// One-line Debug → Reports summary: how far, which element, in which scroller.
export function ScrollAnchorMovedKindView({ report }: { report: Report }) {
  const parsed = ScrollAnchorMovedPayloadSchema.safeParse(report.data);
  if (!parsed.success) return <>{report.message}</>;
  const d = parsed.data;
  return (
    <Inline gap="xs">
      <Badge variant="attention" mono>
        {`${d.peakBy > 0 ? "+" : ""}${Math.round(d.peakBy)} px`}
      </Badge>
      <span className="truncate" title={d.pressed.path}>
        {d.pressed.element}
      </span>
      <span className="text-muted-foreground truncate" title={d.scroller.path}>
        in {d.scroller.element}
      </span>
    </Inline>
  );
}
