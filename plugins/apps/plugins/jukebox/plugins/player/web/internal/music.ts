import type { BackgroundMusicTrackSkip } from "@plugins/music/plugins/background/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { jukeboxSongs } from "@plugins/apps/plugins/jukebox/plugins/library-core/core";
import { currentEntry } from "../../core";
import { usePlayback } from "./store";
import { useJukeboxTransport } from "./transport";

/** What the Jukebox plays, in words, for the music button. */
export function useJukeboxMusicTitle(): string {
  const { queue } = usePlayback();
  if (queue.mix !== null)
    return `YouTube autoplay · after ${queue.mix.seed.title}`;
  return currentEntry(queue)?.song.title ?? "Shuffle your library";
}

/**
 * The Jukebox always has music to offer once the library holds a song: the
 * last queue played in this browser (kept across page loads), else the whole
 * library shuffled (`JukeboxPlayer` starts it on an empty queue).
 */
export function useJukeboxMusicAvailable(): boolean {
  const hasQueue = currentEntry(usePlayback().queue) !== null;
  const songs = useLive(jukeboxSongs, hasQueue ? null : { count: true });
  return hasQueue || (songs.status === "ready" && songs.data > 0);
}

/** The music button's ⏮ / ⏭: the queue's previous and next, as the player bar's. */
export function useJukeboxTrackSkip(): BackgroundMusicTrackSkip {
  const { previous, next } = useJukeboxTransport();
  return { previous, next };
}
