import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ConfigV2 } from "@plugins/config_v2/server";
import { IdKinds } from "@plugins/ids/server";
import { projectProtocolPromptsConfig, projectRunIdKind } from "../core";
import { projectRunKind } from "./internal/arm";
import {
  projectRunFailedKind,
  projectRunsStream,
} from "./internal/report-kind";
import { projectRunsRetention } from "./internal/retention";

export { _projectRuns } from "./internal/tables";

export default {
  description:
    "Registered projects' command runs, portable half: the project_runs ledger (one row per run of a project's declared command — project, command, who asked, checkout and commit, status, exit code, structured result, log, op, landed commit; one unfinished run per project, command and checkout; kept 90 days), its arm of the merged run space (label `<project> · <command>`, outcome from its status), the prun id kind, the Project protocol instructions config (Settings → Config), the project-run-failed report kind (category project: a command failing on a project's main, one row per project and command, its task naming the run's result or output) and the addressed `project-runs` supervisor event stream it is sent to the project's role on.",
  register: [projectRunKind, projectRunsRetention],
  contributions: [
    IdKinds.Kind({ kind: projectRunIdKind }),
    ConfigV2.Register({ descriptor: projectProtocolPromptsConfig }),
    projectRunFailedKind,
    projectRunsStream,
  ],
} satisfies ServerPluginDefinition;
