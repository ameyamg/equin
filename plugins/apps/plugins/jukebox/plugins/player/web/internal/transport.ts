import { useConfig } from "@plugins/config_v2/web";
import { useMusicSource } from "@plugins/music/plugins/background/web";
import {
  advance,
  currentEntry,
  enqueue,
  jump,
  playList,
  previous,
  type QueueSong,
} from "../../core";
import { jukeboxPlayerConfig } from "../../shared/config";
import { JUKEBOX_MUSIC_SOURCE } from "./source";
import { peekController, peekQueue, setQueue, usePlayback } from "./store";

/**
 * Everything that moves the Jukebox's playback — what the library starts
 * playback with, and what the player bar, the queue panel, the media session
 * and the player itself drive it with. Playing and pausing go through the
 * background music service (the Jukebox is its `jukebox` source), so one
 * music plays at a time and it outlives the app's views.
 */
export interface JukeboxTransport {
  /** Play `songs` from `start` — the queue becomes them, "Playing from `scope`". */
  playList(
    songs: readonly QueueSong[],
    start: number,
    scope: string | null,
  ): void;
  /** Queue a song right after the one playing (plays now on an empty queue). */
  playNext(song: QueueSong): void;
  /** Queue a song at the end (plays now on an empty queue). */
  addToQueue(song: QueueSong): void;
  /** Play (resume what the service holds paused, else start the Jukebox). */
  play(): void;
  pause(): void;
  /** Play / pause. */
  toggle(): void;
  /** The next song; past the queue's end, the Mix (Autoplay) or the end. */
  next(): void;
  /** The song before; from the Mix's first pick, back to the queue. */
  previous(): void;
  /** Play the queue entry at `index`. */
  jump(index: number): void;
  /** Play the Mix's pick at `index` (its playlist index). */
  playMixAt(index: number): void;
  /** The song ended or was refused: move on as `next` does. */
  ended(): void;
  /** The service's view of the Jukebox: current, and playing. */
  readonly isCurrent: boolean;
  readonly playing: boolean;
}

/**
 * The Jukebox's transport. `shown`: the caller is an app view on screen —
 * the player bar is, so the service knows the app is in front (its music
 * pauses when the app is left, unless Keep playing across apps).
 */
export function useJukeboxTransport(
  opts: { readonly shown: boolean } = { shown: false },
): JukeboxTransport {
  const music = useMusicSource(JUKEBOX_MUSIC_SOURCE, opts);
  const { autoplay } = useConfig(jukeboxPlayerConfig);
  // Re-render on queue changes, so `next` / `previous` read the latest.
  usePlayback();

  const startIfIdle = (wasEmpty: boolean) => {
    if (wasEmpty || !music.isCurrent) music.play();
  };
  const moveOn = () => {
    const q = peekQueue();
    if (q.mix !== null) {
      // The Mix's picks are the player's; before its playlist has loaded
      // there is nothing to move to yet.
      const controller = peekController();
      const at = controller?.getSnapshot();
      if (at !== undefined && at.kind !== "loading" && at.playlist !== null) {
        controller?.next();
      }
      return;
    }
    const r = advance(q, autoplay);
    setQueue(r.state);
    if (r.kind === "end") music.pause();
  };

  return {
    isCurrent: music.isCurrent,
    playing: music.playing,
    playList: (songs, start, scope) => {
      setQueue(playList(peekQueue(), songs, start, scope));
      music.play();
    },
    playNext: (song) => {
      const wasEmpty = currentEntry(peekQueue()) === null;
      setQueue(enqueue(peekQueue(), song, "next"));
      startIfIdle(wasEmpty);
    },
    addToQueue: (song) => {
      const wasEmpty = currentEntry(peekQueue()) === null;
      setQueue(enqueue(peekQueue(), song, "end"));
      startIfIdle(wasEmpty);
    },
    play: () => (music.isCurrent ? music.resume() : music.play()),
    pause: () => music.pause(),
    toggle: () => {
      if (music.playing) music.pause();
      else if (music.isCurrent) music.resume();
      else music.play();
    },
    next: moveOn,
    ended: moveOn,
    previous: () => {
      const q = peekQueue();
      const controller = peekController();
      if (q.mix !== null && controller !== null) {
        const pick = controller.getSnapshot();
        const at =
          pick.kind === "loading" ? null : (pick.playlist?.index ?? null);
        // The Mix's first pick (1: its 0 is the seed, which just played).
        if (at !== null && at > 1) {
          controller.previous();
          return;
        }
      }
      setQueue(previous(q));
    },
    jump: (index) => {
      setQueue(jump(peekQueue(), index));
      music.play();
    },
    playMixAt: (index) => {
      const controller = peekController();
      if (controller === null)
        throw new Error("jukebox: no player for the Mix");
      controller.playAt(index);
    },
  };
}
