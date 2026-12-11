import { eq, inArray } from "drizzle-orm";
import { db, type DbExecutor } from "@plugins/database/server";
import { implement } from "@plugins/infra/plugins/endpoints/server";
import { serveValue } from "@plugins/network/plugins/live/server";
import {
  fileSuggestedInbox,
  jukeboxInboxSuggestions,
  suggestArtist,
  type InboxSuggestion,
} from "../../core";
import { _jukeboxArtists, _jukeboxSongs } from "./tables";

/** Every inbox song's suggested artist (`suggestArtist`), read whole. */
async function inboxSuggestions(exec: DbExecutor): Promise<InboxSuggestion[]> {
  const songs = await exec
    .select({
      id: _jukeboxSongs.id,
      title: _jukeboxSongs.title,
      artistId: _jukeboxSongs.artistId,
    })
    .from(_jukeboxSongs)
    .where(eq(_jukeboxSongs.inbox, true));
  if (songs.length === 0) return [];
  const artists = await exec
    .select({ id: _jukeboxArtists.id, nameKey: _jukeboxArtists.nameKey })
    .from(_jukeboxArtists);
  return songs.flatMap((song) => {
    const found = suggestArtist(song, artists);
    return found === null
      ? []
      : [{ songId: song.id, artistId: found.artist.id, why: found.why }];
  });
}

export const jukeboxInboxSuggestionsServed = serveValue(
  jukeboxInboxSuggestions,
  {
    source: "db",
    reads: {
      tables: [_jukeboxSongs, _jukeboxArtists],
      reason:
        "a suggestion is an inbox song matched against every artist: a song filed or an artist added moves it",
    },
    loader: async () => ({ suggestions: await inboxSuggestions(db) }),
  },
);

/** Files every suggested inbox song under its artist, in one transaction. */
export const handleFileSuggestedInbox = implement(
  fileSuggestedInbox,
  async () =>
    db.transaction(async (tx) => {
      const suggestions = await inboxSuggestions(tx);
      const byArtist = new Map<string, string[]>();
      for (const s of suggestions) {
        const ids = byArtist.get(s.artistId) ?? [];
        ids.push(s.songId);
        byArtist.set(s.artistId, ids);
      }
      for (const [artistId, songIds] of byArtist) {
        await tx
          .update(_jukeboxSongs)
          .set({
            artistId: artistId as InboxSuggestion["artistId"],
            inbox: false,
          })
          .where(
            inArray(_jukeboxSongs.id, songIds as InboxSuggestion["songId"][]),
          );
      }
      return { filed: suggestions.length };
    }),
);
