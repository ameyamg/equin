import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { ConfigV2 } from "@plugins/config_v2/web";
import { DynamicEnum } from "@plugins/fields/plugins/dynamic-enum/plugins/config/web";
import { useModelChoiceOptions } from "@plugins/conversations/plugins/model-provider/web";
import { imageStudioConfig } from "../core";

export {
  useStartStudioThread,
  useStudioThreadOf,
  useStudioThreadRoot,
} from "./internal/use-studio-thread";
export type {
  StudioRequest,
  ThreadBlocked,
} from "./internal/use-studio-thread";

export default {
  description:
    "Image Studio threads, web half: the thread config in Settings → Config (its model picked from the live catalog, its instructions), useStudioThreadOf (a request's thread: its own conversation when the Studio holds it, else the thread launched about it, by task subject) and useStartStudioThread (files and launches the thread about a request — Image Studio category, image-studio.thread profile, the configured model — with the request, the focused image and the user's words as its first message, then attaches a Studio request to it).",
  contributions: [
    ConfigV2.WebRegister({ descriptor: imageStudioConfig }),
    DynamicEnum.Options({
      field: imageStudioConfig.fields.model,
      useOptions: useModelChoiceOptions,
    }),
  ],
} satisfies PluginDefinition;
