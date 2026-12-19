import { z } from "zod";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import { liveValue } from "@plugins/network/plugins/live/core";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import { VideoIdSchema } from "@plugins/integrations/plugins/youtube/core";

// ── Finding a song a new YouTube video ───────────────────────────────────────
//
// A search is a function of its words and of the song it is for (the ranking
// judges each match against the song's artist, title and — when known — its
// length), so it is keyed by those four and kept: the dialog opened again on the same song shows the
// last answer at once.

/** The most matches one search keeps: YouTube's first results page. */
export const VIDEO_SEARCH_MAX = 20;

/** A search answered less than this long ago is not asked again on open. */
export const VIDEO_SEARCH_FRESH_MS = 24 * 60 * 60 * 1000;

/**
 * A search still `searching` this long after it started is taken for dead (its
 * child was killed before it could write) and may be started again.
 */
export const VIDEO_SEARCH_STALE_MS = 5 * 60 * 1000;

/** The most words a search may send YouTube. */
export const VIDEO_SEARCH_WORDS_MAX = 300;

/** What a search is for: the words typed, and the song the matches are judged against. */
export const VideoSearchQuerySchema = z.object({
  /** The words to search YouTube for (the dialog cuts its opening words to this). */
  search: z.string().trim().min(1).max(VIDEO_SEARCH_WORDS_MAX),
  /** The song's artist ("" when unknown): ranking input, any length. */
  artist: z.string(),
  /** The song's title: ranking input, any length. */
  title: z.string().trim().min(1),
  /**
   * How long the song is, in seconds (its video's length, kept once read):
   * matches are judged against it and labelled Longer / Shorter. Null when
   * unknown: matches are judged against the best matches' length, unlabelled.
   */
  lengthSec: z.number().int().positive().nullable(),
});
export type VideoSearchQuery = z.infer<typeof VideoSearchQuerySchema>;

/** The one key a search is stored under. */
export function videoSearchKey(q: VideoSearchQuery): string {
  return JSON.stringify([
    q.search.trim(),
    q.artist.trim(),
    q.title.trim(),
    q.lengthSec,
  ]);
}

/** One YouTube video a search found, best first. */
export const VideoMatchSchema = z.object({
  videoId: VideoIdSchema,
  /** As the results page names it; null when it named none. */
  title: z.string().nullable(),
  channel: z.string().nullable(),
  /** Null for a live stream, or when the page shows none. */
  durationSec: z.number().nullable(),
  viewCount: z.number().nullable(),
  /** Posted by the artist's own channel (verified, VEVO or "<Artist> - Topic"). */
  artistChannel: z.boolean(),
  /** Short reasons it matches or differs: "Same title", "Artist's channel", "Live", … */
  labels: cappedList(z.string(), { max: 20 }),
});
export type VideoMatch = z.infer<typeof VideoMatchSchema>;

export const VideoMatchesSchema = cappedList(VideoMatchSchema, {
  max: VIDEO_SEARCH_MAX,
});

/**
 * A search's state. `none`: never asked. `searching` keeps the last answer's
 * matches (null when there was none) to show meanwhile. `found` may be empty:
 * YouTube listed nothing that plays here.
 */
export const VideoSearchStateSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({
    kind: z.literal("searching"),
    startedAt: z.coerce.date(),
    previous: VideoMatchesSchema.nullable(),
  }),
  z.object({
    kind: z.literal("found"),
    matches: VideoMatchesSchema,
    at: z.coerce.date(),
  }),
  z.object({
    kind: z.literal("failed"),
    error: z.string(),
    at: z.coerce.date(),
  }),
]);
export type VideoSearchState = z.infer<typeof VideoSearchStateSchema>;

/** One search's state, live: the dialog shows it while the search runs and when it lands. */
export const jukeboxVideoSearch = liveValue("jukebox.video-search", {
  schema: VideoSearchStateSchema,
  query: VideoSearchQuerySchema,
  load: "on-demand",
});

export const SearchSongVideosBodySchema = VideoSearchQuerySchema.extend({
  /**
   * false: only when there is no recent answer (opening the dialog); true:
   * ask YouTube again (the search box submitted).
   */
  refresh: z.boolean(),
});
export type SearchSongVideosBody = z.infer<typeof SearchSongVideosBodySchema>;

/**
 * Search YouTube for a song's new video: the matches land in
 * `jukebox.video-search`. Runs yt-dlp in a detached child, so it needs the
 * computer. `started`: a search is queued (or one already runs); `fresh`:
 * a recent answer stands and nothing was asked.
 */
export const searchSongVideos = defineEndpoint({
  route: "POST /api/jukebox/video-search",
  needsMachine: { feature: "Searching YouTube" },
  body: SearchSongVideosBodySchema,
  response: z.object({ kind: z.enum(["started", "fresh"]) }),
});
