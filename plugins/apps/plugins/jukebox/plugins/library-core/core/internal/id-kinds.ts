import { defineIdKind, type IdOf } from "@plugins/ids/core";

/**
 * The Jukebox app's prefixed id kinds (`plugins/ids`):
 *
 * - `jsong` — a song (`jukebox_songs.id`).
 * - `jart` — an artist (`jukebox_artists.id`).
 * - `jtag` — a tag of the jukebox tag tree (`jukebox_tags.id`).
 * - `jlisten` — one listen of a song (`jukebox_listens.id`), minted by the
 *   database on insert.
 */
export const jukeboxSongIdKind = defineIdKind({
  prefix: "jsong",
  label: "Song",
});
export const jukeboxArtistIdKind = defineIdKind({
  prefix: "jart",
  label: "Artist",
});
export const jukeboxTagIdKind = defineIdKind({ prefix: "jtag", label: "Tag" });
export const jukeboxListenIdKind = defineIdKind({
  prefix: "jlisten",
  label: "Listen",
  shape: "uuid",
});

export type JukeboxSongId = IdOf<typeof jukeboxSongIdKind>;
export type JukeboxArtistId = IdOf<typeof jukeboxArtistIdKind>;
export type JukeboxTagId = IdOf<typeof jukeboxTagIdKind>;
