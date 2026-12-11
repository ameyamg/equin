import { sql } from "drizzle-orm";
import { index, uniqueIndex } from "drizzle-orm/pg-core";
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
      url: true,
      youtubeId: true,
      source: true,
      artistId: true,
      tags: true,
      // Generated from `tags`: never written, it follows them.
      primaryTagId: false,
      inbox: true,
      addedAt: true,
      createdAt: false,
    },
  },
  columns: {
    tags: { default: [] },
    primaryTagId: { generated: () => sql`(tags ->> 0)` },
    inbox: { default: false },
    addedAt: { default: defaultNow() },
    createdAt: { default: defaultNow() },
    updatedAt: { default: defaultNow() },
  },
  indexes: (t) => [
    // A link is one song: the add's and the import's ON CONFLICT target it.
    uniqueIndex("jukebox_songs_url_idx").on(t.url),
    index("jukebox_songs_added_at_idx").on(t.addedAt),
    index("jukebox_songs_artist_id_idx").on(t.artistId),
    index("jukebox_songs_primary_tag_id_idx").on(t.primaryTagId),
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
