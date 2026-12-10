import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { JsonlViewerTool } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/tool-call/web";
import {
  RunProjectCommandInputSchema,
  RunProjectCommandView,
} from "./components/run-project-command-view";
import { LandInputSchema, LandView } from "./components/land-view";

export default {
  description:
    "Renders a repo workspace's project tool calls: run_project_command (the command with its outcome pill — passed, failed with its exit, timed out… — and the call's duration in the row; inside, the command line, its structured result or why it did not pass, its output's tail and its log, opening in the file preview) and land (the commit's subject with its outcome pill — Landed with the project's new main, Check failed with the check run folded inside, Refused with the reason, Stopped when the land's run died; inside, the commit message). A call answered while its run still goes on (both are run tools) shows the run id and where it stands, and a call waiting on one again says so — the shared run-tool part from tool-call.",
  contributions: [
    JsonlViewerTool.Renderer({
      match: /__run_project_command$/,
      icon: symbol("terminal"),
      input: RunProjectCommandInputSchema,
      component: RunProjectCommandView,
    }),
    JsonlViewerTool.Renderer({
      match: /__land$/,
      icon: symbol("merge"),
      input: LandInputSchema,
      component: LandView,
    }),
  ],
} satisfies PluginDefinition;
