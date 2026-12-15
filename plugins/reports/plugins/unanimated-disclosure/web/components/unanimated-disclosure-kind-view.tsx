import type { Report } from "@plugins/reports/core";
import { Inline } from "@plugins/primitives/plugins/css/plugins/inline/web";
import { Badge } from "@plugins/primitives/plugins/css/plugins/badge/web";
import {
  UnanimatedDisclosurePayloadSchema,
  type UnanimatedDisclosurePayload,
} from "@plugins/reports/plugins/unanimated-disclosure/core";

// One-line Debug → Reports summary: why, and which trigger. Keyed on the
// cause union, so a new cause cannot ship unlabelled.
const LABEL: Record<UnanimatedDisclosurePayload["cause"], string> = {
  "no-fold": "no fold",
  "mounted-open": "mounted open",
};

export function UnanimatedDisclosureKindView({ report }: { report: Report }) {
  const parsed = UnanimatedDisclosurePayloadSchema.safeParse(report.data);
  if (!parsed.success) return <>{report.message}</>;
  const d = parsed.data;
  return (
    <Inline gap="xs">
      <Badge variant="attention" mono>
        {LABEL[d.cause]}
      </Badge>
      <span className="truncate" title={d.trigger?.path}>
        {d.trigger?.element ?? "unnamed trigger"}
      </span>
    </Inline>
  );
}
