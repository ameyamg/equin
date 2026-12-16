import type { Report } from "@plugins/reports/core";
import {
  CheckPassLingeredPayloadSchema,
  checkPassLingeredMessage,
} from "../../core";

// One-line summary for the Debug → Reports list — the row's message, derived
// from the payload like `CheckPassHungSummary`.
export function CheckPassLingeredSummary({ report }: { report: Report }) {
  const parsed = CheckPassLingeredPayloadSchema.safeParse(report.data);
  if (!parsed.success) return <>{report.message}</>;
  return <>{checkPassLingeredMessage(parsed.data)}</>;
}
