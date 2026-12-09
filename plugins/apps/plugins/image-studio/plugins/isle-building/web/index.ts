import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { Isle } from "@plugins/apps/plugins/isle/plugins/buildings/web";
import { imageStudioApp } from "@plugins/apps/plugins/image-studio/plugins/shell/core";
import { plateCamera } from "../core";

export default {
  description:
    "Image Studio's building on Isle: a giant mahogany-and-brass bellows plate camera standing in profile on its darkroom — a pleated leather bellows between its two standards, a brass lens whose iris breathes, a focusing cloth stirring over its back, a flash pan that goes off; each flash starts a print on the drying line coming out of noise into a picture.",
  contributions: [
    Isle.Building({ app: imageStudioApp, building: plateCamera }),
  ],
} satisfies PluginDefinition;
