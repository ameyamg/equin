import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ConfigV2 } from "@plugins/config_v2/server";
import { speechVoiceConfig } from "../core";

export default {
  description:
    "Registers the preferred voice per language (speechVoiceConfig) for Settings → Config.",
  contributions: [ConfigV2.Register({ descriptor: speechVoiceConfig })],
} satisfies ServerPluginDefinition;
