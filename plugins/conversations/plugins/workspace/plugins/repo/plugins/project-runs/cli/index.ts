import { defineCliCommand } from "@plugins/framework/plugins/cli/core";

/**
 * One run of a registered project's command, as the `project-runs.exec`
 * supervised job starts it: the command, executed directly from the
 * project's checkout under a host CPU grant, recorded as a `project` op.
 * Everything it runs comes from the run's spec file, which the backend wrote.
 *
 * `detachable`: a supervised child is spawned detached.
 */
export default defineCliCommand<[string], Record<string, never>>({
  name: "project-exec",
  description:
    "Run one registered project's command (a run the backend started) under a host CPU grant, as a `project` op: its output to the run's log, its structured result to the file its environment names — internal, started by the project-runs job",
  detachable: true,
  arguments: [{ name: "runId", description: "The project run (prun-…)" }],
  run: () => import("./run"),
});
