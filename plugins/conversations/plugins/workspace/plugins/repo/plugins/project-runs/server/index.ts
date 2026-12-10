import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ConfigV2 } from "@plugins/config_v2/server";
import { IdKinds } from "@plugins/ids/server";
import { projectProtocolPromptsConfig, projectRunIdKind } from "../core";
import { projectRunKind } from "./internal/arm";
import { projectRunsRetention } from "./internal/retention";

export { _projectRuns } from "./internal/tables";

export default {
  description:
    "Registered projects' command runs, portable half: the project_runs ledger (one row per run of a project's declared command — project, command, who asked, checkout and commit, status, exit code, structured result, log, op, landed commit; one unfinished run per project, command and checkout; kept 90 days), its arm of the merged run space (label `<project> · <command>`, outcome from its status), the prun id kind and the Project protocol instructions config (Settings → Config).",
  register: [projectRunKind, projectRunsRetention],
  contributions: [
    IdKinds.Kind({ kind: projectRunIdKind }),
    ConfigV2.Register({ descriptor: projectProtocolPromptsConfig }),
  ],
} satisfies ServerPluginDefinition;
