import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ExternalService } from "@plugins/integrations/plugins/billing/server";
import { youtubeService } from "../server/internal/service";

export default {
  description:
    "Declares YouTube's oEmbed endpoint (youtube, free) in the external-service catalogue, from the desktop half: the server half that calls it needs the computer (yt-dlp), so no browser host ever reaches it.",
  contributions: [ExternalService(youtubeService)],
} satisfies MachinePluginDefinition;
