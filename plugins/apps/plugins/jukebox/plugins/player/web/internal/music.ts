import type { BackgroundMusicTrackSkip } from "@plugins/music/plugins/background/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { jukeboxSongs } from "@plugins/apps/plugins/jukebox/plugins/library-core/core";
import { currentOfWindow } from "../../core";
import { usePlayback } from "./playback";
import { useJukeboxTransport } from "./transport";

/** What the Jukebox plays, in words, for the music button — the shared queue's song. */
export function useJukeboxMusicTitle(): string {
  const read = usePlayback();
  // Not read yet: the source's own name until the shared queue arrives.
  if (read.status !== "ready") return "Jukebox";
  const { queue } = read.data;
  if (queue.mix !== null)
    return `YouTube autoplay · after ${queue.mix.seed.title}`;
  return currentOfWindow(queue)?.song.title ?? "Shuffle your library";
}

/**
 * The Jukebox always has music to offer once the library holds a song: the
 * shared queue (the last one played, on any device), else the whole library
 * shuffled (`JukeboxPlayer` starts it on an empty queue). Not offered while
 * neither is known yet.
 */
export function useJukeboxMusicAvailable(): boolean {
  const read = usePlayback();
  const hasQueue =
    read.status === "ready" && currentOfWindow(read.data.queue) !== null;
  const songs = useLive(
    jukeboxSongs,
    read.status === "ready" && !hasQueue ? { count: true } : null,
  );
  return hasQueue || (songs.status === "ready" && songs.data > 0);
}

/** The music button's ⏮ / ⏭: the shared queue's previous and next, as the player bar's. */
export function useJukeboxTrackSkip(): BackgroundMusicTrackSkip {
  const { previous, next } = useJukeboxTransport();
  return { previous: () => void previous(), next: () => void next() };
}
