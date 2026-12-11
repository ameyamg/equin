import { eq, sql } from "drizzle-orm";
import type { TagCarrier } from "@plugins/tag-tree/plugins/engine/server";
import { _jukeboxSongs } from "./tables";
import { replaceDeletedTag } from "./tag-edits";

/**
 * The songs as carriers of the tag tree: a deleted tag is replaced, on every
 * song holding it, by its parent (dropped at the root, never duplicated) —
 * inside the tag-tree engine's delete transaction.
 */
export const jukeboxTagsCarrier: TagCarrier = {
  async replaceDeleted(tx, deletedId, parentId) {
    const carrying = await tx
      .select({ id: _jukeboxSongs.id, tags: _jukeboxSongs.tags })
      .from(_jukeboxSongs)
      .where(
        sql`${_jukeboxSongs.tags} @> ${JSON.stringify([deletedId])}::jsonb`,
      );
    for (const song of carrying) {
      await tx
        .update(_jukeboxSongs)
        .set({ tags: replaceDeletedTag(song.tags, deletedId, parentId) })
        .where(eq(_jukeboxSongs.id, song.id));
    }
  },
};
