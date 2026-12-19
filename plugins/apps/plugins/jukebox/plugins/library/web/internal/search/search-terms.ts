import {
  and,
  clause,
  or,
} from "@plugins/network/plugins/live/plugins/filter/core";
import {
  tagDescendants,
  type NamedTagNode,
} from "@plugins/tag-tree/plugins/engine/core";
import type {
  JukeboxSong,
  SongsWhere,
} from "@plugins/apps/plugins/jukebox/plugins/library-core/core";

// The library's search, as data: a query's words, the songs filter it reads
// as, how its songs rank, and which artists and tags it names. Every word
// must match; a song matches a word through its title, its artist or the
// name of one of its tags.

/** A query's words, lowercased, in order. */
export function searchWords(query: string): string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w !== "");
}

/** Whether `name` holds every one of `words`. */
export function namesAll(name: string, words: readonly string[]): boolean {
  const lower = name.toLowerCase();
  return words.every((w) => lower.includes(w));
}

/**
 * The songs filter `words` read as: each word in the title, the artist, or
 * one of the tags whose name holds it — its sub-tags too, as a tag's page
 * and its count read it (`tags`: every tag, to name and nest them).
 * Null with no word: a search for nothing filters nothing.
 */
export function searchWhere(
  words: readonly string[],
  tags: readonly NamedTagNode[],
): SongsWhere | null {
  if (words.length === 0) return null;
  return and(
    ...words.map((w) => {
      const tagIds = [
        ...new Set(
          tags
            .filter((t) => t.name.toLowerCase().includes(w))
            .flatMap((t) => [
              t.id,
              ...tagDescendants(t.id, tags).map((d) => d.id),
            ]),
        ),
      ];
      return or(
        clause("title", "contains", w),
        clause("artist", "contains", w),
        ...(tagIds.length === 0 ? [] : [clause("tags", "hasAny", tagIds)]),
      );
    }),
  ) as SongsWhere;
}

/**
 * Where a song stands for `words` — lower first: its title starts with the
 * query (0), a word of the title starts with it (1), the title holds it (2),
 * the artist does (3), else (a tag: 4).
 */
export function songRank(
  song: Pick<JukeboxSong, "title" | "artist">,
  words: readonly string[],
): number {
  const query = words.join(" ");
  const title = song.title.toLowerCase();
  if (title.startsWith(query)) return 0;
  if ((" " + title).includes(" " + query)) return 1;
  if (title.includes(query)) return 2;
  if ((song.artist ?? "").toLowerCase().includes(query)) return 3;
  return 4;
}

/** `songs` (newest first, as read) in search order: by rank, then as read. */
export function rankSongs<S extends Pick<JukeboxSong, "title" | "artist">>(
  songs: readonly S[],
  words: readonly string[],
): S[] {
  return songs
    .map((song, i) => ({ song, i, rank: songRank(song, words) }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map((x) => x.song);
}
