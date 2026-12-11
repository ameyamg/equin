import { serveTagTree } from "@plugins/tag-tree/plugins/engine/server";
import { jukeboxTagTree } from "../../core";
import { jukeboxTagsCarrier } from "./tag-carrier";
import { _jukeboxTags } from "./tables";

/** The jukebox tag tree, served through the tag-tree engine: a deleted tag's songs move to its parent. */
export const jukeboxTagTreeServed = serveTagTree(jukeboxTagTree, {
  table: _jukeboxTags,
  carriers: [jukeboxTagsCarrier],
});
