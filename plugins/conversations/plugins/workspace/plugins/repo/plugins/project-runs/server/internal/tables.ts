import { sql } from "drizzle-orm";
import { index, uniqueIndex } from "drizzle-orm/pg-core";
import { defineEntity } from "@plugins/infra/plugins/entities/server";
import { projectRunsEntityRef } from "../../core";

// Every run of a registered project's command. Written by the machine half
// only (`startProjectRun` inserts it, the job's end closes it).
const projectRuns = defineEntity(projectRunsEntityRef, {
  primaryKey: "id",
  indexes: (t) => [
    // One unfinished run per (project, command, checkout): a second request
    // while one runs joins it (an agent's) or waits it out (a land's), never
    // a second copy of the same command in the same tree.
    uniqueIndex("project_runs_inflight_uniq")
      .on(t.projectId, t.command, t.checkout)
      .where(sql`${t.finishedAt} IS NULL`),
    index("project_runs_started_idx").on(t.startedAt.desc()),
  ],
});
export const _projectRuns = projectRuns.table;
