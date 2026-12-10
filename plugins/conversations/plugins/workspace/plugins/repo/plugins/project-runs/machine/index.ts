import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { projectRunJob } from "./internal/job";
import { runProjectCommandTool } from "./internal/run-tool";

export type { ProjectFileRead } from "./internal/project-file";
export { readProjectFile } from "./internal/project-file";
export { projectOf } from "./internal/project-of";
export type { StartProjectRun, StartProjectRunRequest } from "./internal/runs";
export {
  awaitProjectRun,
  inflightRunsIn,
  stampLandedSha,
  startProjectRun,
} from "./internal/runs";
export { describeFinishedRun, logTail } from "./internal/answer";
export { runProjectCommandTool } from "./internal/run-tool";

export default {
  description:
    "The project runner: startProjectRun reads a checkout's .equin/project.json, writes the run's spec, inserts its project_runs row (one unfinished run per project, command and checkout — joined by an agent, waited out by a land) and enqueues the workspace.project-run supervised job, whose `./equin project-exec` takes the host CPU grant and records a `project` op; its end closes the row from the run dir (status, exit code, structured result, op). awaitProjectRun waits for a run (woken by the job's end, re-checked once a minute against its supervised run). The run_project_command MCP tool (repo conversations only) runs a declared command and answers its verdict, or its run id to wait on again.",
  register: [projectRunJob, runProjectCommandTool],
} satisfies MachinePluginDefinition;
