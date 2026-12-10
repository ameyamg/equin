import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { ConfigV2 } from "@plugins/config_v2/web";
import { IdKinds } from "@plugins/ids/web";
import { investigateRuns, runLinks } from "@plugins/runs/web";
import { SYSTEM_CATEGORY_ID } from "@plugins/conversations/core";
import { filePreviewBesidePane } from "@plugins/apps/plugins/file-explorer/plugins/browser/web";
import {
  PROJECT_RUN_FAILED_KIND,
  projectProtocolPromptsConfig,
  projectRunArm,
  projectRunIdKind,
} from "../core";
import { projectRunPresentation } from "./internal/presentation";
import { runOnMainAction } from "./internal/run-again";
import { ProjectRunFailedSummary } from "./internal/report-summary";
import { Reports } from "@plugins/reports/web";

export default {
  description:
    "Registered projects' command runs on the merged run surface: a row opens the run's log (its command's stdout and stderr) in a file preview, and the project / command / purpose / status / commit columns only a project run has (the landed commit shown by default), and a Run on main action on each (the same command again on the project's own checkout, POST /api/projects/:project/commands/:command/run). Registers the prun id kind and the Project protocol instructions config (Settings → Config).",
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
    runOnMainAction,
    // A failed run's Investigate action, in every list of runs — an equin
    // task under System (Investigate launches in equin's worktree). A
    // failure on a project's main also files a project-run-failed report,
    // sent to the project's own role, which works in the project's repository.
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
    Reports.KindView({
      match: PROJECT_RUN_FAILED_KIND,
      component: ProjectRunFailedSummary,
    }),
    IdKinds.Kind({ kind: projectRunIdKind }),
    ConfigV2.WebRegister({ descriptor: projectProtocolPromptsConfig }),
  ],
} satisfies PluginDefinition;
