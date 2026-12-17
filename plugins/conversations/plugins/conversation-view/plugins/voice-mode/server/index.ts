import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ConfigV2 } from "@plugins/config_v2/server";
import { voiceModeConfig } from "../core";

export default {
  description:
    "Voice mode, server half: registers the Voice mode config — the instructions every spoken turn carries to the agent (an editable prompt with its declared variables: the reply's language and the voice's gender).",
  contributions: [ConfigV2.Register({ descriptor: voiceModeConfig })],
} satisfies ServerPluginDefinition;
