import type { Report } from "@plugins/reports/core";
import { Inline } from "@plugins/primitives/plugins/css/plugins/inline/web";
import { Badge } from "@plugins/primitives/plugins/css/plugins/badge/web";
import {
  RingCutPayloadSchema,
  type RingCutPayload,
} from "@plugins/reports/plugins/ring-cut/core";

// One-line Debug → Reports summary: cut or covered, and whose ring. Keyed on
// the cause union, so a new cause cannot ship unlabelled.
const LABEL: Record<RingCutPayload["cause"], string> = {
  clipped: "cut",
  covered: "covered",
};

export function RingCutKindView({ report }: { report: Report }) {
  const parsed = RingCutPayloadSchema.safeParse(report.data);
  if (!parsed.success) return <>{report.message}</>;
  const d = parsed.data;
  return (
    <Inline gap="xs">
      <Badge variant="attention" mono>
        {LABEL[d.cause]}
      </Badge>
      <span className="truncate" title={d.element.path}>
        {d.element.element}
      </span>
    </Inline>
  );
}
