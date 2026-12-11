import { integer, pgTable, text } from "drizzle-orm/pg-core";
import { JUKEBOX_VIDEO_SAVES_TABLE } from "@plugins/database/plugins/derived-views/core";
import { defineRollup } from "@plugins/database/plugins/derived-tables/core";
import { _jukeboxSongs } from "./tables";

// How many songs link to each YouTube video: a derived-tables rollup over
// `jukebox_songs`, so the songs window can join it (`saves`) and "Saved
// twice" is a filter the server evaluates (`saves > 1`) — never a list of ids
// the browser would have to send. Derived state: created and reconciled on
// boot, kept current by triggers on `jukebox_songs`, never migrated. A NON-glob
// file, so the drizzle codegen never sees the table.
//
// The call stays on one line with its name constant: the
// `table-defs-in-schema-glob` check reads that line to exempt the handle.
export const _jukeboxVideoSaves = pgTable(JUKEBOX_VIDEO_SAVES_TABLE, {
  videoId: text("video_id").primaryKey(),
  songs: integer("songs").notNull(),
});

/** Per YouTube video a song links to, how many songs link to it. */
export const jukeboxVideoSaves = defineRollup({
  table: _jukeboxVideoSaves,
  key: _jukeboxVideoSaves.videoId,
  select: (scope) => `
    SELECT s.youtube_id AS video_id, count(*)::int AS songs
      FROM jukebox_songs s
     WHERE s.youtube_id IS NOT NULL AND ${scope("s.youtube_id")}
     GROUP BY s.youtube_id`,
  sources: [
    { table: _jukeboxSongs, carry: _jukeboxSongs.youtubeId, reads: [] },
  ],
  // On the change feed: the songs window looks it up by video id, so a
  // reader is routed by the rollup's own rows (a count that moved).
  fed: true,
});
