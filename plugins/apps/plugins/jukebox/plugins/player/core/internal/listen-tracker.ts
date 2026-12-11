import {
  listenPlayThreshold,
  type ListenKind,
} from "@plugins/apps/plugins/jukebox/plugins/library-core/core";

/** What the tracker reads time and arms its one timer with (fakes in tests). */
export interface ListenClock {
  /** Monotonic milliseconds. */
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const realListenClock: ListenClock = {
  now: () => performance.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) =>
    clearTimeout(handle as ReturnType<typeof setTimeout>),
};

interface Listening {
  readonly key: number;
  readonly songId: string;
  /** Milliseconds heard before `since`. */
  heardMs: number;
  /** When the video last started advancing; null while it is not. */
  since: number | null;
  /** It played at least once: leaving it now is a skip. */
  started: boolean;
  /** Counted as a play already: nothing more is recorded for it. */
  counted: boolean;
  /** YouTube refused it: nothing is recorded for it. */
  refused: boolean;
  timer: unknown;
}

/**
 * Turns one queue's playback into listens: per queue entry, at most one
 * `play` or one `skip`. Heard time runs only while the video plays
 * (`playing` … `stopped`); the play is recorded the moment it is heard for
 * its threshold (`listenPlayThreshold`) — one timer armed to the time left,
 * no polling — or when the video ends. An entry left after it started and
 * before it counted is a skip; a refused one records nothing.
 */
export class ListenTracker {
  private current: Listening | null = null;
  /** Where listens go; none set yet: an error, never a lost listen. */
  private record: ((songId: string, kind: ListenKind) => void) | null = null;

  constructor(private readonly clock: ListenClock = realListenClock) {}

  /** Where each listen is sent (the page's write endpoint). */
  setRecorder(record: (songId: string, kind: ListenKind) => void): void {
    this.record = record;
  }

  private emit(songId: string, kind: ListenKind): void {
    if (this.record === null) {
      throw new Error("ListenTracker: a listen before any recorder was set");
    }
    this.record(songId, kind);
  }

  /** The queue's entry `key` (song `songId`) is the one playing now. */
  enter(key: number, songId: string): void {
    if (this.current?.key === key) return;
    this.leave();
    this.current = {
      key,
      songId,
      heardMs: 0,
      since: null,
      started: false,
      counted: false,
      refused: false,
      timer: null,
    };
  }

  /** The entry playing is left (another one, the Mix, nothing). */
  leave(): void {
    const c = this.current;
    if (c === null) return;
    this.stopped();
    this.current = null;
    if (c.started && !c.counted && !c.refused) this.emit(c.songId, "skip");
  }

  /** The entry's video started advancing; `duration` in seconds, null if unknown. */
  playing(duration: number | null): void {
    const c = this.current;
    if (c === null || c.counted || c.refused || c.since !== null) return;
    c.started = true;
    c.since = this.clock.now();
    const left = listenPlayThreshold(duration) * 1000 - c.heardMs;
    if (left <= 0) {
      this.count(c);
      return;
    }
    c.timer = this.clock.setTimeout(() => this.count(c), left);
  }

  /** The video stopped advancing (paused, buffering, ended). */
  stopped(): void {
    const c = this.current;
    if (c === null) return;
    if (c.timer !== null) {
      this.clock.clearTimeout(c.timer);
      c.timer = null;
    }
    if (c.since !== null) {
      c.heardMs += this.clock.now() - c.since;
      c.since = null;
    }
  }

  /** The video played to its end: a play, however short. */
  ended(): void {
    const c = this.current;
    if (c === null) return;
    this.stopped();
    if (c.started) this.count(c);
  }

  /** YouTube refused the entry's video. */
  refused(): void {
    const c = this.current;
    if (c === null) return;
    this.stopped();
    c.refused = true;
  }

  private count(c: Listening): void {
    if (c.counted || c.refused || this.current !== c) return;
    c.counted = true;
    if (c.timer !== null) {
      this.clock.clearTimeout(c.timer);
      c.timer = null;
    }
    this.emit(c.songId, "play");
  }
}
