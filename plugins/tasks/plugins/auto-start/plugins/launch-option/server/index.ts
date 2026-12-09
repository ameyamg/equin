import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ConfigV2 } from "@plugins/config_v2/server";
import { TaskLaunchServer } from "@plugins/tasks/plugins/launch-options/server";
import { setTaskAutoStart } from "@plugins/tasks/plugins/auto-start/server";
import { assertChoiceLaunchable } from "@plugins/conversations/plugins/model-provider/core";
import { getModelCatalog } from "@plugins/conversations/plugins/model-provider/plugins/catalog/server";
import { autoStartConfig, autoStartLaunchOption } from "../core";

export default {
  description:
    "Applies a drafted auto-start model to a newly created task: records the auto-start marker (the model and where it was armed from), or clears it when the draft says Off. It never wakes the launcher: the host does, once every launch option is written.",
  contributions: [
    ConfigV2.Register({ descriptor: autoStartConfig }),
    TaskLaunchServer({
      def: autoStartLaunchOption,
      // The schema checks the id grammar; whether this machine can run the
      // version is the live catalog's answer — a retired or unknown one is a
      // 400 before the task is filed.
      validate: (model) => {
        if (model) assertChoiceLaunchable(model, getModelCatalog());
      },
      // Records the marker only. The host wakes the launcher once every
      // option is written (see TaskLaunchServerEntry.apply): waking it here
      // would launch before the options applied after this one.
      apply: async ({ taskId, armedFrom }, model) => {
        await setTaskAutoStart(taskId, model ? { model, armedFrom } : null);
      },
      // NO `inherit`, deliberately — and the omission is the declaration. This
      // apply ARMS a launch, so inheriting it would start an agent for every
      // task an agent files. Each filing tool decides
      // auto-start explicitly instead.
    }),
  ],
} satisfies ServerPluginDefinition;
