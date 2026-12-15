// ── The play queue, as a pure step over its state ────────────────────────────
//
// What plays: a list of songs and the one playing, the view it was started
// from ("Playing from Electro", a link back to it), and — once the queue has run out with
// autoplay on — YouTube's Mix after its last song. The Mix itself (its picks,
// the one playing) is the YouTube player's; the queue only knows it plays one
// and after which song.

/** A song as the queue plays it: a library song with a YouTube video. */
export interface QueueSong {
  /** The library song's id. */
  readonly id: string;
  readonly title: string;
  readonly artist: string | null;
  readonly youtubeId: string;
}

/** Where a queue was started from: its name, and the view that shows it. */
export interface QueueSource {
  /** "Playing from `name`". */
  readonly name: string;
  /** The app URL of the view it was started from; null when no view shows it. */
  readonly href: string | null;
}

export interface QueueEntry {
  /** Unique in the queue — the same song may be queued twice. */
  readonly key: number;
  readonly song: QueueSong;
  /** The player could not play it (deleted, not embeddable): skipped. */
  readonly refused: boolean;
}

export interface QueueState {
  readonly entries: readonly QueueEntry[];
  /** The entry playing (or held paused); -1 while the queue is empty. */
  readonly index: number;
  /** Where the queue was started from; null for a hand-built queue. */
  readonly source: QueueSource | null;
  /** YouTube's Mix plays after the queue's last song (`seed`). */
  readonly mix: { readonly seed: QueueSong } | null;
  readonly nextKey: number;
}

export const EMPTY_QUEUE: QueueState = {
  entries: [],
  index: -1,
  source: null,
  mix: null,
  nextKey: 0,
};

function entriesOf(
  songs: readonly QueueSong[],
  firstKey: number,
): QueueEntry[] {
  return songs.map((song, i) => ({ key: firstKey + i, song, refused: false }));
}

/** The entry playing, or null (empty queue). In the Mix, the queue's last song. */
export function currentEntry(state: QueueState): QueueEntry | null {
  return state.entries[state.index] ?? null;
}

/**
 * Play `songs` from `start` (an index into `songs`): the queue becomes them.
 * The caller leaves out what cannot play (no YouTube video, a dead one).
 */
export function playList(
  state: QueueState,
  songs: readonly QueueSong[],
  start: number,
  source: QueueSource | null,
): QueueState {
  if (songs.length === 0) throw new Error("queue: nothing to play");
  if (start < 0 || start >= songs.length) {
    throw new Error(`queue: start ${start} outside ${songs.length} songs`);
  }
  return {
    entries: entriesOf(songs, state.nextKey),
    index: start,
    source,
    mix: null,
    nextKey: state.nextKey + songs.length,
  };
}

/**
 * Queue `song` right after the one playing (`next`) or at the end. On an
 * empty queue it becomes the queue; in the Mix it is added after the queue's
 * last song and plays now (the Mix comes after the queue, so the queue
 * resumes).
 */
export function enqueue(
  state: QueueState,
  song: QueueSong,
  where: "next" | "end",
): QueueState {
  const entry: QueueEntry = { key: state.nextKey, song, refused: false };
  const nextKey = state.nextKey + 1;
  if (state.entries.length === 0) {
    return { entries: [entry], index: 0, source: null, mix: null, nextKey };
  }
  if (state.mix !== null) {
    return {
      ...state,
      entries: [...state.entries, entry],
      index: state.entries.length,
      mix: null,
      nextKey,
    };
  }
  const at = where === "next" ? state.index + 1 : state.entries.length;
  return {
    ...state,
    entries: [...state.entries.slice(0, at), entry, ...state.entries.slice(at)],
    nextKey,
  };
}

/** Where moving on from the entry playing leads. */
export type Advance =
  | { kind: "moved"; state: QueueState }
  /** The queue ran out with autoplay on: the Mix after its last song plays. */
  | { kind: "mix"; state: QueueState }
  /** The queue ran out with autoplay off: playback stops. */
  | { kind: "end"; state: QueueState };

/**
 * Move on from the entry playing (it ended, or Next): to the next one not
 * refused; past the last, to the Mix after it (autoplay) or to the end.
 * Not for the Mix itself — its picks are the player's.
 */
export function advance(state: QueueState, autoplay: boolean): Advance {
  if (state.mix !== null) throw new Error("queue: advance in the Mix");
  for (let i = state.index + 1; i < state.entries.length; i++) {
    if (!state.entries[i]!.refused) {
      return { kind: "moved", state: { ...state, index: i } };
    }
  }
  const seed = lastPlayable(state);
  if (autoplay && seed !== -1) {
    // The queue rests on the seed's entry, so Previous from the Mix plays it.
    const mix = { seed: state.entries[seed]!.song };
    return { kind: "mix", state: { ...state, index: seed, mix } };
  }
  return { kind: "end", state };
}

/** The index of the queue's last entry that plays — the Mix's seed — or -1. */
function lastPlayable(state: QueueState): number {
  for (let i = state.entries.length - 1; i >= 0; i--) {
    if (!state.entries[i]!.refused) return i;
  }
  return -1;
}

/**
 * Back to the entry before the one playing (not refused); from the Mix, back
 * to the queue's last song. At the first entry it stays.
 */
export function previous(state: QueueState): QueueState {
  if (state.mix !== null) return { ...state, mix: null };
  for (let i = state.index - 1; i >= 0; i--) {
    if (!state.entries[i]!.refused) return { ...state, index: i };
  }
  return state;
}

/** Play the entry at `index` (leaving the Mix). */
export function jump(state: QueueState, index: number): QueueState {
  if (index < 0 || index >= state.entries.length) {
    throw new Error(`queue: no entry ${index}`);
  }
  return { ...state, index, mix: null };
}

/** The entry `key` could not play: marked, so every pass skips it. */
export function markRefused(state: QueueState, key: number): QueueState {
  return {
    ...state,
    entries: state.entries.map((e) =>
      e.key === key ? { ...e, refused: true } : e,
    ),
  };
}
