import { entityRef } from "@plugins/infra/plugins/entities/core";
import { tagTreeEntityRef } from "@plugins/tag-tree/plugins/engine/core";
import { jukeboxArtistFields, jukeboxSongFields } from "./fields";
import { jukeboxTagIdKind } from "./id-kinds";

// The Jukebox entities by reference — what a browser-safe declaration names
// them with. `server/internal/tables.ts` builds each table from its ref.
export const jukeboxSongsEntityRef = entityRef(
  "jukebox_songs",
  jukeboxSongFields,
);

export const jukeboxArtistsEntityRef = entityRef(
  "jukebox_artists",
  jukeboxArtistFields,
);

/** The one nested tag tree (genre › mood / scene / language …): the base tag columns. */
export const jukeboxTagsEntityRef = tagTreeEntityRef("jukebox_tags", {
  idKind: jukeboxTagIdKind,
});
