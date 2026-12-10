import { defineIdKind, type IdOf } from "@plugins/ids/core";

/** One run of a registered project's command (`project_runs.id`). */
export const projectRunIdKind = defineIdKind({
  prefix: "prun",
  label: "Project run",
});
export type ProjectRunId = IdOf<typeof projectRunIdKind>;
