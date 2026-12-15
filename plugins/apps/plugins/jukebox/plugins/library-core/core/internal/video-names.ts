import { z } from "zod";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import { liveValue } from "@plugins/network/plugins/live/core";
import { VideoIdSchema } from "@plugins/integrations/plugins/youtube/core";

// What YouTube calls a video that is no song of the library — a pick of
// YouTube's Mix: the Mix's player knows only the ids of what it plays next.

/** The most videos one read names: every pick of a Mix (YouTube serves ~50) a queue panel lists. */
export const VIDEO_NAMES_MAX = 120;

export const VideoNamesQuerySchema = z.object({
  ids: cappedList(VideoIdSchema, { max: VIDEO_NAMES_MAX }),
});
export type VideoNamesQuery = z.infer<typeof VideoNamesQuerySchema>;

export const VideoNameSchema = z.object({
  videoId: z.string(),
  /** The video's title, as YouTube's oEmbed names it. */
  title: z.string(),
  /** The channel that posted it. */
  channel: z.string(),
});
export type VideoName = z.infer<typeof VideoNameSchema>;

export const VideoNamesSchema = z.object({
  /**
   * The asked videos YouTube named. One left out is gone, private, or not
   * answered yet (YouTube unreachable: asked again on the next read).
   */
  names: cappedList(VideoNameSchema, { max: VIDEO_NAMES_MAX }),
});
export type VideoNames = z.infer<typeof VideoNamesSchema>;

/**
 * The names of these YouTube videos (title and channel), asked of YouTube's
 * oEmbed once per video and kept in the video ledger (`jukebox_videos`).
 */
export const jukeboxVideoNames = liveValue("jukebox.video-names", {
  schema: VideoNamesSchema,
  query: VideoNamesQuerySchema,
  load: "on-demand",
});
