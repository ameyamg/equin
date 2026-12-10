import { eq, inArray, sql } from "drizzle-orm";
import { expr } from "@plugins/network/plugins/live/plugins/query-resource/core";
import { parsed } from "@plugins/database/plugins/sql-projection/server";
import { runsServed } from "@plugins/runs/server";
import { RunOutcomeSchema } from "@plugins/runs/plugins/run-outcome/core";
import { PROJECT_BUILD_PURPOSES, projectRunArm } from "../../core";
import { _projectRuns } from "./tables";

/**
 * Registered projects' command runs, as an arm of the merged run space.
 *
 * - `label` — `<project> · <command>`;
 * - `outcome` — `running` → running, `passed` → succeeded, `canceled` →
 *   canceled, anything else (failed, timed-out, crashed) → failed;
 * - `trigger` — who asked (land, agent, manual, app);
 * - `namespace` — null: a project run belongs to no equin namespace;
 * - `message` — why a run that did not pass did not.
 *
 * Only the project's releases are listed: its app's builds on its own main
 * (`PROJECT_BUILD_PURPOSES` — a person's Build, main's auto-build). A land's
 * check, an agent's `run_project_command` or a person's Run of another
 * command is a check, not a release — shown in its conversation's op status
 * (the `project` op), as `./equin check` is, never on the runs surface.
 */
export const projectRunKind = runsServed.arm(projectRunArm, {
  from: _projectRuns,
  id: _projectRuns.id,
  base: (j) => ({
    label: expr(sql`concat_ws(' · ', ${j.base.projectId}, ${j.base.command})`, {
      decoder: String,
      sqlType: "text",
      notNull: true,
    }),
    outcome: expr(
      sql`(case ${j.base.status} when 'running' then 'running' when 'passed' then 'succeeded' when 'canceled' then 'canceled' else 'failed' end)::text`,
      {
        decoder: parsed(RunOutcomeSchema, "runs.project.outcome"),
        sqlType: "text",
        notNull: true,
      },
    ),
    trigger: j.base.purpose,
    startedAt: j.base.startedAt,
    finishedAt: j.base.finishedAt,
    namespace: null,
    message: j.base.message,
  }),
  extra: (j) => ({ logPath: j.base.logPath }),
  where: (j) =>
    sql`${eq(j.base.target, "main")} and ${inArray(j.base.purpose, [...PROJECT_BUILD_PURPOSES])}`,
});
