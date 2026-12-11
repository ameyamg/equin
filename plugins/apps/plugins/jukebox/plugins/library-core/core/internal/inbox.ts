import { z } from "zod";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import { liveValue } from "@plugins/network/plugins/live/core";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import { artistKey } from "./artist-key";
import { jukeboxArtistIdKind, jukeboxSongIdKind } from "./id-kinds";

// The inbox: songs saved but not filed yet. Each may come with a suggested
// known artist — the one it already names, or one whose name is in its
// title — which the inbox files it under in one press, or all at once.

/** An artist name shorter than this (once keyed) is never looked for in a title. */
const MIN_MATCH_KEY = 3;

export type ArtistSuggestionWhy = "artist" | "title";

/**
 * The known artist a song is likely by: its own artist when it names one,
 * else the artist whose name appears in its title as whole words (compared
 * by `artistKey`, so case, accents and punctuation do not matter) — the
 * longest such name, so "Daft Punk" wins over "Daft". Null: none fits.
 */
export function suggestArtist<A extends { id: string; nameKey: string }>(
  song: { title: string; artistId: string | null },
  artists: readonly A[],
): { artist: A; why: ArtistSuggestionWhy } | null {
  if (song.artistId !== null) {
    const own = artists.find((a) => a.id === song.artistId);
    if (own !== undefined) return { artist: own, why: "artist" };
  }
  const hay = ` ${artistKey(song.title)} `;
  let best: A | null = null;
  for (const a of artists) {
    if (a.nameKey.length < MIN_MATCH_KEY) continue;
    if (!hay.includes(` ${a.nameKey} `)) continue;
    if (best === null || a.nameKey.length > best.nameKey.length) best = a;
  }
  return best === null ? null : { artist: best, why: "title" };
}

/** The most inbox songs suggested at once: far more than any inbox holds (237 imported). */
const INBOX_SUGGESTIONS_MAX = 5000;

export const InboxSuggestionSchema = z.object({
  songId: jukeboxSongIdKind.schema,
  artistId: jukeboxArtistIdKind.schema,
  why: z.enum(["artist", "title"]),
});
export type InboxSuggestion = z.infer<typeof InboxSuggestionSchema>;

export const InboxSuggestionsSchema = z.object({
  /** One per inbox song that has a suggested artist. */
  suggestions: cappedList(InboxSuggestionSchema, {
    max: INBOX_SUGGESTIONS_MAX,
  }),
});
export type InboxSuggestions = z.infer<typeof InboxSuggestionsSchema>;

/**
 * Every inbox song's suggested artist, live — recomputed on any write to the
 * songs or the artists, so a song filed (or a new artist) moves it at once.
 * Read whole: "File all N known artists" counts and files them all, never
 * only the loaded rows.
 */
export const jukeboxInboxSuggestions = liveValue("jukebox.inbox-suggestions", {
  schema: InboxSuggestionsSchema,
});

/**
 * File every inbox song that has a suggested artist under it (out of the
 * inbox), the suggestions read again inside the write — what is filed is
 * what is suggested at that moment.
 */
export const fileSuggestedInbox = defineEndpoint({
  route: "POST /api/jukebox/inbox/file-suggested",
  response: z.object({ filed: z.number().int() }),
});
