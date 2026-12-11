import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { JUKEBOX_SONG_LISTENS_TABLE } from "@plugins/database/plugins/derived-views/core";
import { defineRollup } from "@plugins/database/plugins/derived-tables/core";
import { _jukeboxListens } from "./tables";

// Per song, what the listens log (`jukebox_listens`) adds up to: how often it
// was played and skipped, and when it was last played — a derived-tables
// rollup the songs window joins (`playCount`, `skipCount`, `lastPlayedAt`),
// so "Most played" and "Never played" are filters and sorts the server
// evaluates. Derived state: created and reconciled on boot, kept current by
// triggers on `jukebox_listens`, never migrated. A NON-glob file, so the
// drizzle codegen never sees the table.
//
// The call stays on one line with its name constant: the
// `table-defs-in-schema-glob` check reads that line to exempt the handle.
export const _jukeboxSongListens = pgTable(JUKEBOX_SONG_LISTENS_TABLE, {
  songId: text("song_id").primaryKey(),
  plays: integer("plays").notNull(),
  skips: integer("skips").notNull(),
  /** The last play's time; null for a song only ever skipped. */
  lastPlayedAt: timestamp("last_played_at", { withTimezone: true }),
});

/** Per song listened to, its plays, skips and last play. */
export const jukeboxSongListens = defineRollup({
  table: _jukeboxSongListens,
  key: _jukeboxSongListens.songId,
  select: (scope) => `
    SELECT l.song_id,
           (count(*) FILTER (WHERE l.kind = 'play'))::int AS plays,
           (count(*) FILTER (WHERE l.kind = 'skip'))::int AS skips,
           max(l.at) FILTER (WHERE l.kind = 'play') AS last_played_at
      FROM jukebox_listens l
     WHERE ${scope("l.song_id")}
     GROUP BY l.song_id`,
  sources: [
    {
      table: _jukeboxListens,
      carry: _jukeboxListens.songId,
      reads: [_jukeboxListens.kind, _jukeboxListens.at],
    },
  ],
  // On the change feed: the songs window looks it up by song id.
  fed: true,
});
