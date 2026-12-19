import {
  enumTextField,
  textField,
} from "@plugins/fields/plugins/text/plugins/config/core";
import { nullable } from "@plugins/fields/core";
import { intField } from "@plugins/fields/plugins/int/plugins/config/core";
import { dateField } from "@plugins/fields/plugins/date/plugins/config/core";
import { durationField } from "@plugins/fields/plugins/duration/plugins/config/core";
import { SONG_LENGTH_STATES } from "./song-length";
import {
  liveCollection,
  type LiveRowsCollection,
} from "@plugins/network/plugins/live/core";
import {
  defineTagTree,
  TAG_TREE_MAX,
} from "@plugins/tag-tree/plugins/engine/core";
import {
  jukeboxArtistsEntityRef,
  jukeboxSongsEntityRef,
  jukeboxTagsEntityRef,
} from "./entity-refs";

/**
 * The songs, live, as a window the song DataView pages through (a few
 * thousand songs: never read whole). Besides the song's own listed fields it
 * computes two single-valued fields a DataView groups by — a song's `tags`
 * are a list, which no grouping takes:
 *
 * - `artist` — the artist's name (joined on `artistId`); null when unknown.
 * - `genre` — the name of the ROOT of the song's first tag (Electro for a song
 *   tagged Synthwave under Electro); null for an untagged song.
 *
 * Both are joins, so an artist rename or a tag rename / move reaches every
 * row through the change feed. So is `videoStatus` — the verdict on the
 * song's YouTube video (`jukebox_videos`): `gone` / `not-embeddable` once a
 * player refused it (the library dims it, a queue skips it), null while
 * nothing is known against it. `length` is how long the video is (ms), read
 * from YouTube without playing it and kept once read — so a song whose video
 * was removed since keeps it; null while not read yet, or when YouTube had
 * none to give (a video removed before it was ever read) — the carried
 * `lengthState` says which (`SongLengthState`). `playCount` / `skipCount` / `lastPlayedAt`
 * are the song's listens summed (`jukebox_song_listens`). `youtubeId` is listed so a player can ask
 * which videos are songs (`{ youtubeId: { in: ids } }`). `replacedUrl` /
 * `videoReplacedAt` are carried: the link a replaced video had, and when.
 */
export const jukeboxSongs = liveCollection("jukebox.songs", {
  from: jukeboxSongsEntityRef,
  pick: [
    "title",
    "originalTitle",
    "source",
    "tags",
    "inbox",
    "addedAt",
    "addedMonth",
    "youtubeId",
  ],
  fields: {
    artist: nullable(textField({ label: "Artist" })),
    genre: nullable(textField({ label: "Genre" })),
    /** `ok` | `gone` | `not-embeddable` (`EmbedStatus`), null when unknown. */
    videoStatus: nullable(textField({ label: "Video" })),
    /** How long the song's video is (ms); null while unknown. */
    length: nullable(durationField({ label: "Length" })),
    /**
     * How many songs link to the song's YouTube video (itself included); null
     * for a song with none. More than one: the video was saved twice.
     */
    saves: nullable(intField({ label: "Saves of its video" })),
    /** Times played (`jukebox_listens`); null for a song never played or skipped. */
    playCount: nullable(intField({ label: "Plays" })),
    /** Times skipped; null for a song never listened to. */
    skipCount: nullable(intField({ label: "Skips" })),
    /** When it was last played; null for a song never played. */
    lastPlayedAt: nullable(dateField({ label: "Last played" })),
  },
  carry: {
    pick: ["id", "url", "artistId", "replacedUrl", "videoReplacedAt"],
    fields: {
      /** Whether `length` is read, not read yet, or unknown for good. */
      lengthState: enumTextField(SONG_LENGTH_STATES),
    },
  },
  id: "id",
  sortable: [
    "title",
    "artist",
    "genre",
    "source",
    "addedAt",
    "length",
    "playCount",
    "skipCount",
    "lastPlayedAt",
  ],
  default: { orderBy: [["addedAt", "desc"]], limit: 100 },
  maxLimit: 500,
  count: true,
});

/** A song as the library reads it. */
export type JukeboxSong =
  typeof jukeboxSongs extends LiveRowsCollection<infer R> ? R : never;

/**
 * Every artist, live, whole: the sidebar nests artists under tags and the
 * inbox suggests from all of them.
 */
export const jukeboxArtists = liveCollection("jukebox.artists.all", {
  from: jukeboxArtistsEntityRef,
  pick: ["name", "createdAt"],
  carry: { pick: ["id", "nameKey"] },
  id: "id",
  all: {
    orderBy: [["name", "asc"]],
    unbounded: {
      reason:
        "a person's own artists, every one of them nested in the sidebar's tag tree",
      // The imported bookmarks hold 272.
      budget: 2000,
    },
  },
});

/**
 * The tag tree, live, as flat rows in rank order — read whole, capped at the
 * engine's `TAG_TREE_MAX`. The tag-tree spelling written out (the resource
 * scanners read only an inline literal).
 */
export const jukeboxTags = liveCollection("jukebox.tags.all", {
  from: jukeboxTagsEntityRef,
  pick: ["name"],
  carry: {
    pick: [
      "id",
      "parentId",
      "color",
      "childColors",
      "icon",
      "rank",
      "createdAt",
      "updatedAt",
    ],
  },
  id: "id",
  all: {
    orderBy: [["rank", "asc"]],
    max: TAG_TREE_MAX,
  },
});

/** The Jukebox tag tree: the `:tree` id `jukebox` of the tag-tree endpoints. */
export const jukeboxTagTree = defineTagTree({
  id: "jukebox",
  entity: jukeboxTagsEntityRef,
  collection: jukeboxTags,
});
