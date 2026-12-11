import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { TaskLaunch } from "@plugins/tasks/plugins/launch-options/web";
import { EFFORT_REGISTRY } from "@plugins/conversations/plugins/effort-provider/core";
import { effortLaunchOption } from "../core";
import { EffortLaunchControl } from "./components/effort-control";
import { EffortPillValue, EffortPillMenu } from "./components/effort-pill";
import { useTaskEffortBinding } from "./internal/binding";
import { symbol } from "@plugins/ui/plugins/icons/core";

export { useTaskEffort } from "./hooks";

export default {
  description:
    "Per-task thinking-mode (effort) picker, contributed as a launch option of both the task detail's Prompt card and the task-draft popover; the selection is applied to Claude Code on launch.",
  contributions: [
    // A launch option, not a section: it configures how the agent runs, so it
    // belongs beside the description and the Launch button rather than in its
    // own one-line card down the pane.
    TaskLaunch.Option({
      id: effortLaunchOption.id,
      label: "Thinking mode",
      description:
        "How hard the agent thinks before acting. Higher modes are slower but do better on tricky tasks; Auto leaves it to Claude Code.",
      def: effortLaunchOption,
      component: EffortLaunchControl,
      // Shares the `run` cluster with the auto-start model: on a composer bar
      // the two read as one control — the model, then how hard it thinks.
      pill: {
        icon: symbol("signal-cellular-alt"),
        Value: EffortPillValue,
        // No `unsetLabel`: Auto is the ordinary case, so the fused pill reads
        // just the model — the thinking mode stays one click away in its menu.
        MenuGroup: EffortPillMenu,
        cluster: "run",
        side: "end",
      },
      useTaskBinding: useTaskEffortBinding,
      summarize: (level) => (level ? EFFORT_REGISTRY[level].label : null),
    }),
  ],
} satisfies PluginDefinition;
