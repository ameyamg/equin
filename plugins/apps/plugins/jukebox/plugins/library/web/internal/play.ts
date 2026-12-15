import { useCallback } from "react";
import { useLiveReader } from "@plugins/network/plugins/live/web";
import {
  jukeboxPlaylist,
  type PlaylistQuery,
} from "@plugins/apps/plugins/jukebox/plugins/library-core/core";
import { useJukeboxPlayer } from "@plugins/apps/plugins/jukebox/plugins/player/web";
import type { LinkTarget } from "@plugins/primitives/plugins/link-gesture/core";

export interface PlayRequest {
  /** Which songs, read from the server whole (never just the loaded rows). */
  query: PlaylistQuery;
  /** "Playing from …" in the player bar. */
  name: string;
  /**
   * The view that shows these songs — the player bar's title opens it. Null
   * only when no view shows them.
   */
  link: LinkTarget | null;
  /** Shuffled, or in the query's order. */
  shuffle?: boolean;
  /** Start at this song (in order: from it on); absent, at the first. */
  startSongId?: string;
}

/**
 * Plays a scope: reads its playlist (`jukebox.playlist` — every playable
 * song of the scope, or of one group of it) at the press, then hands it to
 * the player. Resolves once the queue holds it; a failed read rejects (the
 * pressed button shows it).
 */
export function usePlayScope(): (request: PlayRequest) => Promise<void> {
  const read = useLiveReader();
  const player = useJukeboxPlayer();
  const { playList } = player;
  return useCallback(
    async ({ query, name, link, shuffle = false, startSongId }) => {
      const answer = await read(jukeboxPlaylist, query);
      if (answer.status !== "ready") {
        throw new Error(
          `jukebox.playlist answered ${answer.status} for ${name}: it declares no refusal`,
        );
      }
      const songs = shuffle
        ? shuffled(answer.data.songs)
        : [...answer.data.songs];
      // Said, never a silent no-op: the pressed button shows the failure.
      if (songs.length === 0) {
        throw new Error(`Nothing in ${name} plays on YouTube`);
      }
      const start =
        startSongId === undefined
          ? 0
          : songs.findIndex((s) => s.id === startSongId);
      if (start === -1) {
        throw new Error(
          `This song is not in ${name}'s playlist (its video may have just been found dead)`,
        );
      }
      await playList(songs, start, { name, href: link?.href() ?? null });
    },
    [read, playList],
  );
}

/** A uniformly shuffled copy (Fisher–Yates). */
function shuffled<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
