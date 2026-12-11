import { z } from "zod";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import { liveValue } from "@plugins/network/plugins/live/core";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import { TAG_TREE_MAX } from "@plugins/tag-tree/plugins/engine/core";
import { jukeboxArtistIdKind, jukeboxTagIdKind } from "./id-kinds";

// Explore: the library seen whole — when each genre was saved, who was saved
// most, and what needs tidying. One small value over the whole library.

/**
 * The first year Explore draws a column for. The ♪ bookmarks were imported
 * into Chrome on 18 Mar 2013, so every earlier save is dated on or before that
 * day: the 2013 column holds them all ("≤'13").
 */
export const EXPLORE_FIRST_YEAR = 2013;

/** How many artists "Most-saved artists" ranks. */
export const TOP_ARTISTS_COUNT = 15;

/** Years from {@link EXPLORE_FIRST_YEAR} to well past today. */
const YEARS_MAX = 200;

/** Songs saved per year: `count` songs whose (UTC) year saved, folded into ≥ {@link EXPLORE_FIRST_YEAR}, is `year`. */
const YearCountSchema = z.object({
  year: z.number().int(),
  count: z.number().int(),
});

export const ExploreSchema = z.object({
  songs: z.number().int(),
  /** Artists with at least one song. */
  artists: z.number().int(),
  /** Songs whose YouTube video is not known dead: what plays here. */
  playable: z.number().int(),
  /** Every year with a save, ascending, the oldest folded into {@link EXPLORE_FIRST_YEAR}. */
  years: cappedList(YearCountSchema, { max: YEARS_MAX }),
  /**
   * Per genre (root tag) with a song, its songs per year — a song counted in
   * every genre its tags reach, once in each. Only the years with a save.
   */
  genres: cappedList(
    z.object({
      tagId: jukeboxTagIdKind.schema,
      songs: z.number().int(),
      /** Per year: `count` songs, `playable` of them play here (what its cell's play plays). */
      years: cappedList(
        YearCountSchema.extend({ playable: z.number().int() }),
        { max: YEARS_MAX },
      ),
    }),
    { max: TAG_TREE_MAX },
  ),
  /** The {@link TOP_ARTISTS_COUNT} artists with the most songs, most first. */
  topArtists: cappedList(
    z.object({
      id: jukeboxArtistIdKind.schema,
      name: z.string(),
      songs: z.number().int(),
    }),
    { max: TOP_ARTISTS_COUNT },
  ),
  housekeeping: z.object({
    /** Songs linking to a video another song links to too. */
    savedTwice: z.number().int(),
    /** Songs with no YouTube video (SoundCloud, Bandcamp, …). */
    notOnYouTube: z.number().int(),
    /** Songs whose video was found removed, private or closed to embedding. */
    deleted: z.number().int(),
    /**
     * Distinct videos oEmbed has no decided answer for yet: `deleted` may
     * still grow by checking them (`sweepVideos`).
     */
    unchecked: z.number().int(),
  }),
});
export type Explore = z.infer<typeof ExploreSchema>;

/**
 * Explore's numbers, live, recomputed on any write to the songs, artists,
 * tags or the dead-video ledger.
 */
export const jukeboxExplore = liveValue("jukebox.explore", {
  schema: ExploreSchema,
});

/**
 * Check every video oEmbed has no decided answer for, in the background (a
 * job: a few in flight, each bounded), so "Deleted from YouTube" counts the
 * whole library, not only what the player happened to try. Enqueuing while a
 * sweep runs joins it.
 */
export const sweepVideos = defineEndpoint({
  route: "POST /api/jukebox/videos/sweep",
  response: z.object({ queued: z.literal(true) }),
});
