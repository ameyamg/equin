import type { BackgroundMusicTrackSkip } from "@plugins/music/plugins/background/web";
import { currentEntry } from "../../core";
import { usePlayback } from "./store";
import { useJukeboxTransport } from "./transport";

/** What the Jukebox plays, in words, for the music button. */
export function useJukeboxMusicTitle(): string {
  const { queue } = usePlayback();
  if (queue.mix !== null)
    return `YouTube autoplay · after ${queue.mix.seed.title}`;
  return currentEntry(queue)?.song.title ?? "";
}

/** The Jukebox has music to offer once something was queued. */
export function useJukeboxMusicAvailable(): boolean {
  return currentEntry(usePlayback().queue) !== null;
}

/** The music button's ⏮ / ⏭: the queue's previous and next, as the player bar's. */
export function useJukeboxTrackSkip(): BackgroundMusicTrackSkip {
  const { previous, next } = useJukeboxTransport();
  return { previous, next };
}
