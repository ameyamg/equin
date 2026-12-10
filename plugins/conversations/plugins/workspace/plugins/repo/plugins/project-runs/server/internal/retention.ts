import { defineRetention } from "@plugins/infra/plugins/retention/server";
import { _projectRuns } from "./tables";

/** A run record outlives its log (the run dir's 30 days) by two months. */
export const projectRunsRetention = defineRetention({
  table: _projectRuns,
  column: "startedAt",
  ttlDays: 90,
  perWorktree: true,
});
