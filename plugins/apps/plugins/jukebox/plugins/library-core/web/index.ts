import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { IdKinds } from "@plugins/ids/web";
import {
  jukeboxArtistIdKind,
  jukeboxSongIdKind,
  jukeboxTagIdKind,
} from "../core";

export {
  useJukeboxArtists,
  useJukeboxTags,
  useAddSong,
  useUpdateSong,
  useDeleteSong,
  useReportVideoRefused,
  useFileSuggestedInbox,
  useSweepVideos,
} from "./internal/hooks";

export default {
  description:
    "Contract layer for the Jukebox app, web half: the live artists and tag-tree hooks and the song mutations (add — by link alone too —, edit, delete, file the inbox's suggested songs, sweep the videos not checked yet). The songs are read through `jukeboxSongs` (core) — a DataView's live source.",
  contributions: [
    IdKinds.Kind({ kind: jukeboxSongIdKind }),
    IdKinds.Kind({ kind: jukeboxArtistIdKind }),
    IdKinds.Kind({ kind: jukeboxTagIdKind }),
  ],
} satisfies PluginDefinition;
