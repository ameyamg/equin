import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { TaskLaunch } from "@plugins/tasks/plugins/launch-options/web";
import { FieldPresentation } from "@plugins/network/plugins/live/web";
import { taskWorkspaceShape, workspaceLaunchOption } from "../core";
import { WorkspaceLaunchControl } from "./components/workspace-control";
import {
  WorkspacePillMenu,
  WorkspacePillValue,
  workspaceIconOf,
  worktreeIcon,
} from "./components/workspace-pill";
import { useTaskWorkspaceBinding } from "./internal/binding";

export default {
  description:
    "Workspace picker as a launch option: where the task's agent runs — the worktree, one of the registered scratch profiles, or one of the registered repositories — on the task-draft composer (a pill whose menu lists every workspace, details on hover, and ends with Add a repository…, an inline form) and the task detail's Prompt card (a select, with Add a repository… in a popover beside it); a repository added there is selected. Presents the stated project (tasks_ext_workspace.project) on every list whose rows reach a task.",
  contributions: [
    // The `project` field of every list whose rows reach a task: the
    // registered project the task states as its workspace.
    FieldPresentation.Register({ owner: taskWorkspaceShape.exposure }),
    TaskLaunch.Option({
      id: workspaceLaunchOption.id,
      label: "Workspace",
      description:
        "Where the agent runs: a worktree (a git checkout of this repo with its own database and deploy), a scratch directory set up by a profile, or a worktree of a registered external repository.",
      def: workspaceLaunchOption,
      component: WorkspaceLaunchControl,
      pill: {
        icon: worktreeIcon,
        iconOf: workspaceIconOf,
        Value: WorkspacePillValue,
        MenuGroup: WorkspacePillMenu,
        side: "start",
      },
      useTaskBinding: useTaskWorkspaceBinding,
      summarize: (spec) =>
        spec?.kind === "scratch"
          ? `Scratch: ${spec.profile}`
          : spec?.kind === "repo"
            ? `Repository: ${spec.project}`
            : null,
    }),
  ],
} satisfies PluginDefinition;
