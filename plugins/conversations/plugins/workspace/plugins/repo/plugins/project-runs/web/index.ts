import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { ConfigV2 } from "@plugins/config_v2/web";
import { IdKinds } from "@plugins/ids/web";
import { investigateRuns, runLinks } from "@plugins/runs/web";
import { SYSTEM_CATEGORY_ID } from "@plugins/conversations/core";
import { filePreviewBesidePane } from "@plugins/apps/plugins/file-explorer/plugins/browser/web";
import {
  projectProtocolPromptsConfig,
  projectRunArm,
  projectRunIdKind,
} from "../core";
import { projectRunPresentation } from "./internal/presentation";

export default {
  description:
    "Registered projects' command runs on the merged run surface: a row opens the run's log (its command's stdout and stderr) in a file preview, and the project / command / purpose / status / commit columns only a project run has (the landed commit shown by default). Registers the prun id kind and the Project protocol instructions config (Settings → Config).",
  contributions: [
    runLinks(projectRunArm, (run, { openPane }) => {
      const own = projectRunArm.read(run);
      if (own === null)
        throw new Error(
          `[project-runs] run ${run.runKey} is not a project run`,
        );
      return openPane.to(
        filePreviewBesidePane,
        { path: own.logPath },
        { mode: "push" },
      );
    }),
    projectRunPresentation,
    // A failed run's Investigate action, in every list of runs. Filed under
    // System until a project's failures route to its own role (the runner's
    // next phase: failure reports and role delivery).
    investigateRuns(projectRunArm, {
      noun: "project run",
      categoryId: SYSTEM_CATEGORY_ID,
      whereToDig: (run) => {
        const own = projectRunArm.read(run);
        return [
          own === null
            ? "the run's log (Debug → Runs, open the row);"
            : `the command's output: ${own.logPath} (the run dir beside it holds run.json — what ran — outcome.json and result.json);`,
          `the run row: \`select * from project_runs where id = '${run.id}'\` via \`query_db\` (status, exit code, message, structured result, op id);`,
          "the op in Debug → Profiling → Ops (its slug is repo-<project>-<attempt|main>): how long it waited for its CPU grant and ran.",
        ];
      },
    }),
    IdKinds.Kind({ kind: projectRunIdKind }),
    ConfigV2.WebRegister({ descriptor: projectProtocolPromptsConfig }),
  ],
} satisfies PluginDefinition;
