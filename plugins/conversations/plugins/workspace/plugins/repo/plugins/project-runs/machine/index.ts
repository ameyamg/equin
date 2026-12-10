import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { projectRunJob } from "./internal/job";
import { runProjectCommandTool } from "./internal/run-tool";
import { runProjectCommandEndpoint } from "../core";
import { handleRunProjectCommand } from "./internal/run-endpoint";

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
export { latestMainBuild } from "./internal/builds";
export { runProjectCommandTool } from "./internal/run-tool";

export default {
  description:
    "The project runner: startProjectRun reads a checkout's .equin/project.json, writes the run's spec, inserts its project_runs row (one unfinished run per project, command and checkout — joined by an agent, waited out by a land) and enqueues the workspace.project-run supervised job, whose `./equin project-exec` takes the host CPU grant and records a `project` op; its end closes the row from the run dir (status, exit code, structured result, op). awaitProjectRun waits for a run (woken by the job's end, re-checked once a minute against its supervised run). The run_project_command MCP tool (repo conversations only) runs a declared command and answers its verdict, or its run id to wait on again. POST /api/projects/:project/commands/:command/run is a person's Run: the command on the project's own checkout (main), interactive lane, purpose manual. Every run on a project's main that closes syncs the project-run-failed reports (a (project, command) whose latest main run did not pass stands as one report; a pass clears it) and sends a newly filed one to the project's role — the background supervisor whose own workspace is the project — on the addressed project-runs stream.",
  register: [projectRunJob, runProjectCommandTool],
  httpRoutes: {
    [runProjectCommandEndpoint.route]: handleRunProjectCommand,
  },
} satisfies MachinePluginDefinition;
