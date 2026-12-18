import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { jukeboxVideoSearchServed } from "./internal/served";
import { videoSearchRetention } from "./internal/retention";

// The searches' table and live read. Starting a search runs yt-dlp, so it is
// the `machine/` half's.
export {
  beginVideoSearch,
  failVideoSearch,
  finishVideoSearch,
} from "./internal/writes";

export default {
  description:
    "Finding a Jukebox song a new video, server half: the jukebox_video_searches table (one row per search — its words and the song it judges matches against — with its state and ranked matches) and its live read, jukebox.video-search; searches answered more than 30 days ago are swept nightly.",
  contributions: [...jukeboxVideoSearchServed.declare],
  register: [videoSearchRetention],
} satisfies ServerPluginDefinition;
