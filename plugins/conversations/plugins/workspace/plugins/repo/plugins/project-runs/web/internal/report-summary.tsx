import type { Report } from "@plugins/reports/core";
import {
  projectRunFailedMessage,
  ProjectRunFailedPayloadSchema,
} from "../../core";

// One line for the Debug → Reports list:
// "game · check fails on main: gdUnit4: 3 tests failed".
export function ProjectRunFailedSummary({ report }: { report: Report }) {
  const parsed = ProjectRunFailedPayloadSchema.safeParse(report.data);
  if (!parsed.success) return <>{report.message}</>;
  return <>{projectRunFailedMessage(parsed.data)}</>;
}
