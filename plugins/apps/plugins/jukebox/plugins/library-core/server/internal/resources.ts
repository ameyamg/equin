import { sql } from "drizzle-orm";
import { serveCollection } from "@plugins/network/plugins/live/server";
import { parsed } from "@plugins/database/plugins/sql-projection/server";
import {
  expr,
  type LookupJoin,
} from "@plugins/network/plugins/live/plugins/query-resource/core";
import { z } from "zod";
import {
  jukeboxArtists,
  jukeboxSongs,
  jukeboxTags,
  SONG_LENGTH_STATES,
} from "../../core";
import {
  _jukeboxArtists,
  _jukeboxSongs,
  _jukeboxTags,
  _jukeboxVideos,
} from "./tables";
import { _jukeboxVideoSaves } from "./video-saves";
import { _jukeboxSongListens } from "./song-listens";

// The song's artist, N:1 on `artist_id` — LEFT: a song may have none.
const artistLookup: LookupJoin<"artist", typeof _jukeboxArtists> = {
  kind: "lookup",
  alias: "artist",
  table: _jukeboxArtists,
  pk: _jukeboxArtists.id,
  on: { from: "base", col: _jukeboxSongs.artistId },
  required: false,
};

// The song's first tag and its two ancestors, chained LEFT lookups on the tag
// tree: the genre is the root among them. Real joins, so a tag rename or move
// is routed to the songs it re-genres.
const tagLookup: LookupJoin<"tag", typeof _jukeboxTags> = {
  kind: "lookup",
  alias: "tag",
  table: _jukeboxTags,
  pk: _jukeboxTags.id,
  on: { from: "base", col: _jukeboxSongs.primaryTagId },
  required: false,
};
const parentTagLookup: LookupJoin<"parentTag", typeof _jukeboxTags> = {
  kind: "lookup",
  alias: "parentTag",
  table: _jukeboxTags,
  pk: _jukeboxTags.id,
  on: { from: "tag", col: _jukeboxTags.parentId },
  required: false,
};
const grandTagLookup: LookupJoin<"grandTag", typeof _jukeboxTags> = {
  kind: "lookup",
  alias: "grandTag",
  table: _jukeboxTags,
  pk: _jukeboxTags.id,
  on: { from: "parentTag", col: _jukeboxTags.parentId },
  required: false,
};

// The verdict on the song's YouTube video — LEFT: most videos were never
// refused, and a song with no YouTube id has none.
const videoLookup: LookupJoin<"video", typeof _jukeboxVideos> = {
  kind: "lookup",
  alias: "video",
  table: _jukeboxVideos,
  pk: _jukeboxVideos.videoId,
  on: { from: "base", col: _jukeboxSongs.youtubeId },
  required: false,
};

// How many songs link to the song's video — absent for a song with none.
// A lookup on the rollup's table, which is on the change feed (`fed`).
const savesJoin: LookupJoin<"saves", typeof _jukeboxVideoSaves> = {
  kind: "lookup",
  alias: "saves",
  table: _jukeboxVideoSaves,
  pk: _jukeboxVideoSaves.videoId,
  on: { from: "base", col: _jukeboxSongs.youtubeId },
  required: false,
};

// The song's plays, skips and last play — absent for a song never listened
// to. A lookup on the rollup's table, on the change feed (`fed`).
const listensJoin: LookupJoin<"listens", typeof _jukeboxSongListens> = {
  kind: "lookup",
  alias: "listens",
  table: _jukeboxSongListens,
  pk: _jukeboxSongListens.songId,
  on: { from: "base", col: _jukeboxSongs.id },
  required: false,
};

const lengthStateSchema = z.enum(SONG_LENGTH_STATES);

export const jukeboxSongsServed = serveCollection(jukeboxSongs, {
  from: _jukeboxSongs,
  joins: [
    artistLookup,
    tagLookup,
    parentTagLookup,
    grandTagLookup,
    videoLookup,
    savesJoin,
    listensJoin,
  ],
  columns: {
    artist: (j) => j.artist.name,
    videoStatus: (j) => j.video.status,
    length: (j) => j.video.lengthMs,
    // Read; not read yet (never asked — unless oEmbed found it removed, which
    // the length job never asks — or asked again later); else unknown for
    // good. The same rule as `videosWithoutLength`'s selection.
    lengthState: (j) =>
      expr(
        sql`CASE
          WHEN ${j.video.lengthMs} IS NOT NULL THEN 'known'
          WHEN ${j.base.youtubeId} IS NULL THEN 'unknown'
          WHEN ${j.video.lengthRetryAfter} IS NOT NULL THEN 'pending'
          WHEN ${j.video.lengthCheckedAt} IS NULL
           AND ${j.video.status} IS DISTINCT FROM 'gone' THEN 'pending'
          ELSE 'unknown' END`,
        {
          decoder: parsed(lengthStateSchema, "jukebox.songs.lengthState"),
          sqlType: "text",
          notNull: true,
        },
      ),
    saves: (j) => j.saves.songs,
    playCount: (j) => j.listens.plays,
    skipCount: (j) => j.listens.skips,
    lastPlayedAt: (j) => j.listens.lastPlayedAt,
    // The root among the first tag and its ancestors. A tree deeper than
    // three levels names the third level's tag: the jukebox tree is two deep
    // (genre › mood / scene).
    genre: (j) =>
      expr(
        sql`CASE WHEN ${j.tag.parentId} IS NULL THEN ${j.tag.name} WHEN ${j.parentTag.parentId} IS NULL THEN ${j.parentTag.name} ELSE ${j.grandTag.name} END`,
        { decoder: String, sqlType: "text" },
      ),
  },
});

export const jukeboxArtistsServed = serveCollection(jukeboxArtists, {
  from: _jukeboxArtists,
});

export const jukeboxTagsServed = serveCollection(jukeboxTags, {
  from: _jukeboxTags,
});
