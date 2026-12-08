import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { Trigger } from "@plugins/infra/plugins/events/server";
import { LiveColumns } from "@plugins/network/plugins/live/server";
import { pushLanded } from "@plugins/tasks/plugins/tasks-core/server";
import { markProgressPushedJob } from "./internal/push-job";
import { conversationProgressRowsServed } from "./internal/resource";
import { conversationProgress } from "./internal/tables";

export { conversationProgress } from "./internal/tables";
export { markProgressPushedJob } from "./internal/push-job";

export default {
  description:
    "Tracks each conversation through four phases (research → design → implementation → pushed): serves the per-conversation progress row, exposes its phase (and whether one is classified) to every conversation list (LiveColumns.Expose — the queue's pushed sets too, as it declares pushedSets), and marks every conversation of an attempt pushed when its work lands. The git heuristic that classifies the first three phases runs in the machine half.",
  contributions: [
    ...conversationProgressRowsServed.declare,
    LiveColumns.Expose(conversationProgress),
    Trigger({
      on: pushLanded,
      do: markProgressPushedJob,
      with: {},
      oneShot: false,
    }),
  ],
  register: [markProgressPushedJob],
} satisfies ServerPluginDefinition;
