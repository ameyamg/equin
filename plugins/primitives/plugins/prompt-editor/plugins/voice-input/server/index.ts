import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ConfigV2 } from "@plugins/config_v2/server";
import { voiceInputConfig } from "../core";

export default {
  description:
    "Registers the Voice input engine setting (browser | on-device) for Settings → Config.",
  contributions: [ConfigV2.Register({ descriptor: voiceInputConfig })],
} satisfies ServerPluginDefinition;
