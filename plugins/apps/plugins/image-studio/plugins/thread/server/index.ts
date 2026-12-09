import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ConfigV2 } from "@plugins/config_v2/server";
import { TaskCategory } from "@plugins/tasks/plugins/task-category/server";
import { IMAGE_STUDIO_CATEGORY_ID, imageStudioConfig } from "../core";

export default {
  description:
    "Image Studio threads, server half: the Image Studio task category (every Studio thread is one task under it in the Agent Manager) and the thread config (model, instructions).",
  contributions: [
    TaskCategory({
      id: IMAGE_STUDIO_CATEGORY_ID,
      label: "Image Studio",
      order: 40,
    }),
    ConfigV2.Register({ descriptor: imageStudioConfig }),
  ],
} satisfies ServerPluginDefinition;
