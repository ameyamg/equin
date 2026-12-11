import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ConfigV2 } from "@plugins/config_v2/server";
import { jukeboxPlayerConfig } from "../shared/config";

export default {
  description:
    "The Jukebox player, server half: registers the player config (Autoplay — YouTube's Mix after the queue ends) for Settings → Config.",
  contributions: [ConfigV2.Register({ descriptor: jukeboxPlayerConfig })],
} satisfies ServerPluginDefinition;
