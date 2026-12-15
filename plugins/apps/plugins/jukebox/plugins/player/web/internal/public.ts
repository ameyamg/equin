import { currentOfWindow } from "../../core";
import { usePlayback } from "./playback";
import { useJukeboxTransport } from "./transport";
import type { QueueSong, QueueSource } from "../../core";

/** What the library starts playback with, and what it marks as playing. */
export interface JukeboxPlayer {
  /**
   * Play `songs` from `start`: the queue becomes them, "Playing from
   * `source.name`" — its title in the player bar opens `source.href`.
   */
  playList(
    songs: readonly QueueSong[],
    start: number,
    source: QueueSource,
  ): Promise<void>;
  /** Queue a song right after the one playing (plays now on an empty queue). */
  playNext(song: QueueSong): Promise<void>;
  /** Queue a song at the end (plays now on an empty queue). */
  addToQueue(song: QueueSong): Promise<void>;
  /** The library song playing (or held paused) — null in the Mix, before anything played, or not known yet. */
  readonly nowPlayingSongId: string | null;
}

/**
 * The Jukebox player, for the library's views: start a list, queue a song,
 * and which song plays — the shared queue's, whichever tab or device plays
 * it. Turn a library row into a `QueueSong` with `playableOf` (core) — a song
 * with no YouTube video opens its link instead, a dead one is not offered.
 */
export function useJukeboxPlayer(): JukeboxPlayer {
  const transport = useJukeboxTransport();
  const read = usePlayback();
  const queue = read.status === "ready" ? read.data.queue : null;
  const entry = queue === null ? null : currentOfWindow(queue);
  return {
    playList: transport.playList,
    playNext: transport.playNext,
    addToQueue: transport.addToQueue,
    nowPlayingSongId: queue?.mix === null ? (entry?.song.id ?? null) : null,
  };
}
