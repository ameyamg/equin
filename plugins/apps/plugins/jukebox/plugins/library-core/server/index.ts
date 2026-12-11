import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { IdKinds } from "@plugins/ids/server";
import { TagTrees } from "@plugins/tag-tree/plugins/engine/server";
import {
  addSong,
  deleteSong,
  fileSuggestedInbox,
  jukeboxArtistIdKind,
  jukeboxSongIdKind,
  jukeboxTagIdKind,
  reportVideoRefused,
  updateSong,
} from "../core";
import {
  handleAddSong,
  handleDeleteSong,
  handleReportVideoRefused,
  handleUpdateSong,
} from "./internal/handlers";
import {
  jukeboxArtistsServed,
  jukeboxSongsServed,
  jukeboxTagsServed,
} from "./internal/resources";
import { jukeboxTagTreeServed } from "./internal/tag-tree";
import {
  jukeboxLibraryShapeServed,
  jukeboxPlaylistServed,
} from "./internal/library-reads";
import {
  handleFileSuggestedInbox,
  jukeboxInboxSuggestionsServed,
} from "./internal/inbox";

export { importSongs, type ImportSongsResult } from "./internal/import";
export { jukeboxTagTreeServed } from "./internal/tag-tree";

export default {
  description:
    "Contract layer for the Jukebox app, server half: the jukebox_songs / jukebox_artists / jukebox_tags tables, the live songs window (artist and genre joined in, so a rename reaches every row), the whole artists and tags sets, the song writes (add into the inbox, edit title / artist by name / tags / inbox, delete — an artist left with no song is deleted), the tag tree served through the tag-tree engine, importSongs (a generic songs file, idempotent by link), and the dead-video ledger jukebox_videos (the player's refusal, POST /api/jukebox/videos/:videoId/refused, recorded with oEmbed's answer and resolved to a verdict the songs window joins in as videoStatus); the library's shape (jukebox.library-shape: per tag its rolled-up song / artist counts and cover, per artist its songs, inbox count, tags and avatar) and its playlists (jukebox.playlist: a scope's playable songs — all, a tag, an artist, a saved view or the inbox — one group of it, in the song view's order — read on demand by Play, Shuffle and a group's play); a song added by its link alone is titled from it (a YouTube video's own title through oEmbed); the inbox's suggestions (jukebox.inbox-suggestions: each inbox song's likely known artist — its own, or one named in its title) and POST /api/jukebox/inbox/file-suggested, which files every suggested song under its artist in one write.",
  httpRoutes: {
    [addSong.route]: handleAddSong,
    [updateSong.route]: handleUpdateSong,
    [deleteSong.route]: handleDeleteSong,
    [reportVideoRefused.route]: handleReportVideoRefused,
    [fileSuggestedInbox.route]: handleFileSuggestedInbox,
  },
  contributions: [
    IdKinds.Kind({ kind: jukeboxSongIdKind }),
    IdKinds.Kind({ kind: jukeboxArtistIdKind }),
    IdKinds.Kind({ kind: jukeboxTagIdKind }),
    ...jukeboxSongsServed.declare,
    ...jukeboxArtistsServed.declare,
    ...jukeboxTagsServed.declare,
    ...jukeboxLibraryShapeServed.declare,
    ...jukeboxPlaylistServed.declare,
    ...jukeboxInboxSuggestionsServed.declare,
    TagTrees.Tree(jukeboxTagTreeServed),
  ],
} satisfies ServerPluginDefinition;
