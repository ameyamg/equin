import { liveArm } from "@plugins/network/plugins/live/core";
import { runs } from "@plugins/runs/core";
import { projectRunFields, projectRunsEntityRef } from "./records";

/** The run kind of a registered project's command in the `runs` union. */
export const PROJECT_RUN_KIND = "project";

/**
 * The fields only a project run has — its slice of the `runs` union. Picked
 * from the project-run entity by name; `logPath` is carried (a row opens its
 * log).
 */
export const projectRunArm = liveArm(runs, PROJECT_RUN_KIND, {
  label: "Project",
  // After GitHub (35): another repository's runs.
  order: 40,
  from: projectRunsEntityRef,
  pick: [
    "projectId",
    "command",
    "commandLine",
    "purpose",
    "status",
    "exitCode",
    "headSha",
    "landedSha",
    "attemptId",
    "conversationId",
  ],
  carry: { logPath: projectRunFields.logPath },
  sortable: ["projectId", "command", "purpose"],
});
