import { currentEntry } from "../../core";
import { usePlayback } from "./store";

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
