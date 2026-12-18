import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import {
  SavedViewActions,
  SongActions,
  SongInfo,
} from "@plugins/apps/plugins/jukebox/plugins/library/web";
import { FindVideoAction, FindVideoInfoAction } from "./internal/row-action";
import { FindVideosViewAction } from "./internal/view-action";

export { useFindVideo, type FindVideoOptions } from "./internal/use-find-video";
export type { FindVideoSong } from "./components/find-video-dialog";

export default {
  description:
    "Find a Jukebox song a new YouTube video when its own was removed: a removed song's Find video row action, the info card's Find a new video and Broken links' header Find new videos (every song the view shows, in its order), and useFindVideo(songs) — the dialog (one song, or a list reviewed one by one: \"N of M\", Skip) with the song's YouTube matches searched live (thumbnail, length, title, channel with a check for the artist's own, views, Best match and short reasons), a pasted link instead, a preview playing the picked video beside the bookmark's own title, and Use this video — nothing changes before it — which gives the song the new video and keeps the old link in its history.",
  contributions: [
    SongActions({ id: "find-video", component: FindVideoAction }),
    SongInfo.DeadActions({ id: "find-video", component: FindVideoInfoAction }),
    SavedViewActions({ id: "find-videos", component: FindVideosViewAction }),
  ],
} satisfies PluginDefinition;
