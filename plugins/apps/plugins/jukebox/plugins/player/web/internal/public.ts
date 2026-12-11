import { currentEntry } from "../../core";
import { usePlayback } from "./store";
import { useJukeboxTransport } from "./transport";
import type { QueueSong } from "../../core";

/** What the library starts playback with, and what it marks as playing. */
export interface JukeboxPlayer {
  /** Play `songs` from `start`: the queue becomes them, "Playing from `scope`". */
  playList(songs: readonly QueueSong[], start: number, scope: string): void;
  /** Queue a song right after the one playing (plays now on an empty queue). */
  playNext(song: QueueSong): void;
  /** Queue a song at the end (plays now on an empty queue). */
  addToQueue(song: QueueSong): void;
  /** The library song playing (or held paused) — null in the Mix or before anything played. */
  readonly nowPlayingSongId: string | null;
}

/**
 * The Jukebox player, for the library's views: start a list, queue a song,
 * and which song plays. Turn a library row into a `QueueSong` with
 * `playableOf` (core) — a song with no YouTube video opens its link instead,
 * a dead one is not offered.
 */
export function useJukeboxPlayer(): JukeboxPlayer {
  const transport = useJukeboxTransport();
  const { queue } = usePlayback();
  const entry = currentEntry(queue);
  return {
    playList: transport.playList,
    playNext: transport.playNext,
    addToQueue: transport.addToQueue,
    nowPlayingSongId: queue.mix === null ? (entry?.song.id ?? null) : null,
  };
}
