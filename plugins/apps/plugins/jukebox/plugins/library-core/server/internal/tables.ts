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
} from "../../core";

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
 * and the queue skips it.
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
});
