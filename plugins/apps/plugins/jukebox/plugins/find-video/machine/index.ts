import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { searchSongVideos } from "../core";
import { handleSearchSongVideos } from "./internal/handlers";
import { videoSearchJob } from "./internal/search-job";

export default {
  description:
    "Finding a Jukebox song a new video, desktop half: POST /api/jukebox/video-search (needsMachine) marks the search searching and starts jukebox.video-search, a supervised job whose child runs yt-dlp's YouTube search for the typed words, drops what oEmbed says will not play, ranks the rest against the song and labels each match (Same title, Artist's channel, Live, …).",
  register: [videoSearchJob],
  httpRoutes: {
    [searchSongVideos.route]: handleSearchSongVideos,
  },
} satisfies MachinePluginDefinition;
