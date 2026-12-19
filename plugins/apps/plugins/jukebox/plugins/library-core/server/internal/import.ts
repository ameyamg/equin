import { db } from "@plugins/database/server";
import {
  ensureTagPath,
  type ServedTagTree,
} from "@plugins/tag-tree/plugins/engine/server";
import { jukeboxSongIdKind, type ImportFile } from "../../core";
import { _jukeboxSongs } from "./tables";
import { blankToNull, findOrCreateArtist, linkOf } from "./songs-repo";
import { jukeboxVideoLinked } from "./tables-video-linked-event";

/** What an import wrote. */
export interface ImportSongsResult {
  /** Songs added. */
  readonly added: number;
  /** Songs whose link was a song already: left as they are. */
  readonly skipped: number;
  /** Tag paths named by the file (each created when missing). */
  readonly tagPaths: number;
  /** Distinct artist names (by key) the added songs name. */
  readonly artists: number;
}

/**
 * Adds an import file's songs, idempotent by link: a link that is a song
 * already is skipped and never overwritten, so a re-run adds nothing and an
 * edit made since stays. Tag paths are created through the tag-tree engine
 * (each under the tree's lock) first; the songs and their artists are then
 * written in one transaction.
 */
export async function importSongs(
  tree: ServedTagTree,
  file: ImportFile,
): Promise<ImportSongsResult> {
  const pathIds = new Map<string, string>();
  for (const song of file.songs) {
    for (const path of song.tags) {
      if (path.length === 0) {
        throw new Error(`"${song.title}" (${song.url}) has an empty tag path`);
      }
      const key = JSON.stringify(path);
      if (!pathIds.has(key)) pathIds.set(key, await ensureTagPath(tree, path));
    }
  }
  const tagIdsOf = (paths: readonly (readonly string[])[]): string[] => {
    const ids: string[] = [];
    for (const path of paths) {
      const id = pathIds.get(JSON.stringify(path));
      if (id === undefined)
        throw new Error(`tag path ${path.join(" › ")} not resolved`);
      if (!ids.includes(id)) ids.push(id);
    }
    return ids;
  };

  return db.transaction(async (tx) => {
    let added = 0;
    let linkedVideo = false;
    const artistIds = new Set<string>();
    // Links already songs, and those this file names twice: skipped before
    // their artist is looked up, so a skipped song never creates an artist.
    const known = new Set(
      (await tx.select({ url: _jukeboxSongs.url }).from(_jukeboxSongs)).map(
        (s) => s.url,
      ),
    );
    for (const song of file.songs) {
      const link = linkOf(song.url);
      if (known.has(link.url)) continue;
      known.add(link.url);
      const artist = song.artist ?? null;
      const artistId =
        artist === null ? null : await findOrCreateArtist(tx, artist);
      const [inserted] = await tx
        .insert(_jukeboxSongs)
        .values({
          id: jukeboxSongIdKind.mint(),
          title: song.title,
          originalTitle: blankToNull(song.originalTitle ?? null),
          ...link,
          artistId,
          tags: tagIdsOf(song.tags),
          inbox: song.inbox,
          addedAt: new Date(song.addedAt),
        })
        .onConflictDoNothing({ target: _jukeboxSongs.url })
        .returning({
          id: _jukeboxSongs.id,
          youtubeId: _jukeboxSongs.youtubeId,
        });
      if (inserted) {
        added += 1;
        if (artistId !== null) artistIds.add(artistId);
        if (inserted.youtubeId !== null) linkedVideo = true;
      }
    }
    // One emission for the whole file: the length job reads every video
    // still without a length.
    if (linkedVideo) await jukeboxVideoLinked.emit({}, { tx });
    return {
      added,
      skipped: file.songs.length - added,
      tagPaths: pathIds.size,
      artists: artistIds.size,
    };
  });
}
