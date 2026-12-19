import { sql } from "drizzle-orm";
import {
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { parsedText } from "@plugins/database/plugins/sql-column/server";
import { EmbedStatusSchema } from "@plugins/integrations/plugins/youtube/core";
import {
  defineEntity,
  defaultNow,
} from "@plugins/infra/plugins/entities/server";
import { defineTagTreeTable } from "@plugins/tag-tree/plugins/engine/server";
import {
  jukeboxArtistsEntityRef,
  jukeboxSongsEntityRef,
  jukeboxTagsEntityRef,
  jukeboxListenIdKind,
  jukeboxSongIdKind,
  ListenKindSchema,
} from "../../core";
import { idColumn, idRef } from "@plugins/ids/server";

// Physical tables for the Jukebox app, derived from the field records in
// `core/internal/fields.ts`. A load-order leaf (no other plugin's tables, no
// top-level await): drizzle-kit's sync loader evaluates it. Re-exported with a
// leading `_` for drizzle-kit's schema glob.

const songs = defineEntity(jukeboxSongsEntityRef, {
  primaryKey: "id",
  updatedAt: {
    touchedBy: {
      id: false,
      title: true,
      originalTitle: true,
      url: true,
      youtubeId: true,
      replacedUrl: true,
      videoReplacedAt: true,
      source: true,
      artistId: true,
      tags: true,
      // Generated from `tags`: never written, it follows them.
      primaryTagId: false,
      inbox: true,
      addedAt: true,
      // Generated from `addedAt`.
      addedMonth: false,
      createdAt: false,
    },
  },
  columns: {
    tags: { default: [] },
    primaryTagId: { generated: () => sql`(tags ->> 0)` },
    inbox: { default: false },
    addedAt: { default: defaultNow() },
    addedMonth: {
      generated: () =>
        sql`(EXTRACT(MONTH FROM (added_at AT TIME ZONE 'UTC')))::integer`,
    },
    createdAt: { default: defaultNow() },
    updatedAt: { default: defaultNow() },
  },
  indexes: (t) => [
    // A link is one song: the add's and the import's ON CONFLICT target it.
    uniqueIndex("jukebox_songs_url_idx").on(t.url),
    index("jukebox_songs_added_at_idx").on(t.addedAt),
    index("jukebox_songs_artist_id_idx").on(t.artistId),
    index("jukebox_songs_primary_tag_id_idx").on(t.primaryTagId),
    index("jukebox_songs_added_month_idx").on(t.addedMonth),
  ],
});

const artists = defineEntity(jukeboxArtistsEntityRef, {
  primaryKey: "id",
  columns: { createdAt: { default: defaultNow() } },
  indexes: (t) => [
    // One artist per normalised name (`artistKey`).
    uniqueIndex("jukebox_artists_name_key_idx").on(t.nameKey),
  ],
});

const tags = defineTagTreeTable(jukeboxTagsEntityRef, {});

export const _jukeboxSongs = songs.table;
export const _jukeboxArtists = artists.table;
export const _jukeboxTags = tags.table;

/**
 * What is known about each YouTube video a song links to: an observation
 * ledger (the player's refusals and oEmbed's answers, each in its own
 * columns, so neither overwrites the other's evidence) plus `status`, the
 * verdict resolved from both on every write (`resolveVideoStatus`). A video
 * with no row has never been refused: it is presumed to play. The songs
 * window joins `status` in as `videoStatus`, so the library dims a dead song
 * and the queue skips it — and `lengthMs` as the song's `length`.
 */
export const _jukeboxVideos = pgTable("jukebox_videos", {
  /** The YouTube id — the value `jukebox_songs.youtube_id` holds. */
  videoId: text("video_id").primaryKey(),
  /** The resolved verdict; null while no source has a decided answer. */
  status: parsedText("status", EmbedStatusSchema),
  playerStatus: parsedText("player_status", EmbedStatusSchema),
  /** The IFrame API `onError` code. */
  playerCode: integer("player_code"),
  playerCheckedAt: timestamp("player_checked_at", { withTimezone: true }),
  oembedStatus: parsedText("oembed_status", EmbedStatusSchema),
  /** The HTTP status oEmbed answered, also the ones that say nothing. */
  oembedCode: integer("oembed_code"),
  oembedCheckedAt: timestamp("oembed_checked_at", { withTimezone: true }),
  /** The video's title as oEmbed last named it; null until a 200 named it. */
  title: text("title"),
  /** The channel that posted it, as oEmbed last named it. */
  channel: text("channel"),
  /**
   * How long the video is, in ms (whole seconds, as YouTube gives them),
   * read without playing it (the `jukebox.videos.lengths` job). Kept once
   * read, so a song whose video is removed later still has its length. Null
   * while not read yet (`lengthCheckedAt` null, or `lengthRetryAfter` set),
   * or when YouTube had none to give (unavailable, a live stream).
   * `songLengthState` (core) is the one reading of the three columns.
   */
  lengthMs: integer("length_ms"),
  /** When YouTube was last asked the length; null while never asked. */
  lengthCheckedAt: timestamp("length_checked_at", { withTimezone: true }),
  /**
   * YouTube gave no length last time but may later (a premiere not started,
   * an error it did not expect for this video): ask again from then on. Null
   * once it answered for good.
   */
  lengthRetryAfter: timestamp("length_retry_after", { withTimezone: true }),
});

/**
 * Every time a song was listened to: an append-only log the player writes
 * (`recordListen`). A `play` is a song heard for its threshold
 * (`LISTEN_PLAY_THRESHOLD_S`, or half a shorter video) or to its end; a
 * `skip` one left after it started and before it counted. Per song, the
 * `jukebox_song_listens` rollup (`./song-listens.ts`) sums it for the songs
 * window. A song's listens go with it.
 */
export const _jukeboxListens = pgTable(
  "jukebox_listens",
  {
    id: idColumn(jukeboxListenIdKind),
    songId: idRef(jukeboxSongIdKind, "song_id", () => _jukeboxSongs.id, {
      onDelete: "cascade",
    }).notNull(),
    kind: parsedText("kind", ListenKindSchema).notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("jukebox_listens_song_id_idx").on(t.songId)],
);

/**
 * The library's recent searches (the top search's, `recordSearch`): one row
 * per query, when it was last acted on. Trimmed to the latest
 * `RECENT_SEARCHES_MAX` on every write.
 */
export const _jukeboxSearches = pgTable("jukebox_searches", {
  query: text("query").primaryKey(),
  searchedAt: timestamp("searched_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
