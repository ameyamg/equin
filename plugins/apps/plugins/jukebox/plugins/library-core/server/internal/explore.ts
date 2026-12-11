import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@plugins/database/server";
import { executeRows } from "@plugins/database/plugins/sql-rows/core";
import { serveValue } from "@plugins/network/plugins/live/server";
import {
  DEAD_VIDEO_STATUSES,
  EXPLORE_FIRST_YEAR,
  jukeboxArtistIdKind,
  jukeboxExplore,
  jukeboxTagIdKind,
  TOP_ARTISTS_COUNT,
  type Explore,
} from "../../core";
import { PLAYABLE, TAG_ANCESTRY } from "./library-reads";
import {
  _jukeboxArtists,
  _jukeboxSongs,
  _jukeboxTags,
  _jukeboxVideos,
} from "./tables";

/** A song's year saved, in UTC, the oldest folded into the first column. */
const YEAR = sql.raw(
  `GREATEST(EXTRACT(YEAR FROM (s.added_at AT TIME ZONE 'UTC'))::int, ${EXPLORE_FIRST_YEAR})`,
);

const DEAD = sql.raw(
  `v.status IN (${DEAD_VIDEO_STATUSES.map((s) => `'${s}'`).join(", ")})`,
);

const GenreYears = z.array(
  z.object({
    year: z.number().int(),
    count: z.number().int(),
    playable: z.number().int(),
  }),
);

async function loadExplore(): Promise<Explore> {
  const [totals] = await executeRows(db, {
    query: sql`SELECT
        count(*)::int AS songs,
        count(DISTINCT s.artist_id)::int AS artists,
        (count(*) FILTER (WHERE ${PLAYABLE}))::int AS playable,
        (count(*) FILTER (WHERE s.youtube_id IS NULL))::int AS not_on_youtube,
        (count(*) FILTER (WHERE ${DEAD}))::int AS deleted,
        (count(*) FILTER (WHERE s.youtube_id IN (
           SELECT youtube_id FROM jukebox_songs WHERE youtube_id IS NOT NULL
            GROUP BY youtube_id HAVING count(*) > 1)))::int AS saved_twice,
        (count(DISTINCT s.youtube_id) FILTER (
           WHERE s.youtube_id IS NOT NULL AND v.oembed_status IS NULL))::int AS unchecked
        FROM jukebox_songs s
        LEFT JOIN jukebox_videos v ON v.video_id = s.youtube_id`,
    row: z.object({
      songs: z.number().int(),
      artists: z.number().int(),
      playable: z.number().int(),
      not_on_youtube: z.number().int(),
      deleted: z.number().int(),
      saved_twice: z.number().int(),
      unchecked: z.number().int(),
    }),
  });
  if (totals === undefined) throw new Error("jukebox.explore: no totals row");
  const years = await executeRows(db, {
    query: sql`SELECT ${YEAR} AS year, count(*)::int AS count
        FROM jukebox_songs s GROUP BY 1 ORDER BY 1`,
    row: z.object({ year: z.number().int(), count: z.number().int() }),
  });
  const genres = await executeRows(db, {
    query: sql`WITH RECURSIVE ${TAG_ANCESTRY},
      song_genre AS (
        SELECT DISTINCT ta.anc_id AS tag_id, s.id, ${YEAR} AS year,
               (${PLAYABLE}) AS playable
          FROM jukebox_songs s
          LEFT JOIN jukebox_videos v ON v.video_id = s.youtube_id
          CROSS JOIN LATERAL jsonb_array_elements_text(s.tags) AS st(tag_id)
          JOIN tag_anc ta ON ta.tag_id = st.tag_id
          JOIN jukebox_tags root ON root.id = ta.anc_id AND root.parent_id IS NULL
      ),
      per_year AS (
        SELECT tag_id, year, count(*)::int AS count,
               (count(*) FILTER (WHERE playable))::int AS playable
          FROM song_genre GROUP BY 1, 2
      )
      SELECT tag_id AS "tagId",
             sum(count)::int AS songs,
             jsonb_agg(jsonb_build_object('year', year, 'count', count, 'playable', playable) ORDER BY year) AS years
        FROM per_year GROUP BY tag_id ORDER BY songs DESC, tag_id`,
    row: z.object({
      tagId: jukeboxTagIdKind.schema,
      songs: z.number().int(),
      years: GenreYears,
    }),
  });
  const topArtists = await executeRows(db, {
    query: sql`SELECT a.id, a.name, count(*)::int AS songs
        FROM jukebox_artists a JOIN jukebox_songs s ON s.artist_id = a.id
       GROUP BY a.id, a.name
       ORDER BY songs DESC, a.name
       LIMIT ${TOP_ARTISTS_COUNT}`,
    row: z.object({
      id: jukeboxArtistIdKind.schema,
      name: z.string(),
      songs: z.number().int(),
    }),
  });
  return {
    songs: totals.songs,
    artists: totals.artists,
    playable: totals.playable,
    years,
    genres,
    topArtists,
    housekeeping: {
      savedTwice: totals.saved_twice,
      notOnYouTube: totals.not_on_youtube,
      deleted: totals.deleted,
      unchecked: totals.unchecked,
    },
  };
}

export const jukeboxExploreServed = serveValue(jukeboxExplore, {
  source: "db",
  reads: {
    tables: [_jukeboxSongs, _jukeboxArtists, _jukeboxTags, _jukeboxVideos],
    reason:
      "Explore counts every song by year, genre and artist, and the ledger's verdicts and checks",
  },
  loader: loadExplore,
});
