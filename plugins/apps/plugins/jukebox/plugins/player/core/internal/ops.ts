import {
  advance,
  currentEntry,
  enqueue,
  jump,
  markRefused,
  playList,
  previous,
  type QueueState,
} from "./queue";
import type {
  ActivePlayer,
  PlayerOp,
  QueueOp,
  QueueOutcome,
  QueueWindow,
} from "./schema";
import { WINDOW_AFTER, WINDOW_BEFORE } from "./schema";

// The server's step over the shared playback: the queue reducer (`queue.ts`)
// driven by ops that name the entry they act on, and the active page's
// record. Pure, so the handler and the tests run the same code.

export interface QueueStep {
  readonly state: QueueState;
  readonly outcome: QueueOutcome;
}

const UNCHANGED = (state: QueueState): QueueStep => ({
  state,
  outcome: "unchanged",
});

/**
 * Apply one queue op. An op naming an entry that is no longer the one it
 * acted on (a Next pressed on two pages at once, a late "ended") changes
 * nothing. `autoplay`: past the queue's end, the Mix plays.
 */
export function applyQueueOp(
  state: QueueState,
  op: QueueOp,
  autoplay: boolean,
): QueueStep {
  switch (op.kind) {
    case "play-list":
      return {
        state: playList(state, op.songs, op.start, op.source),
        outcome: "moved",
      };
    case "enqueue":
      return { state: enqueue(state, op.song, op.where), outcome: "moved" };
    case "next": {
      // The Mix's picks are its player's: the queue does not move in it.
      if (state.mix !== null || currentEntry(state)?.key !== op.from) {
        return UNCHANGED(state);
      }
      const r = advance(state, autoplay);
      return { state: r.state, outcome: r.kind };
    }
    case "previous": {
      if (currentEntry(state)?.key !== op.from) return UNCHANGED(state);
      const next = previous(state);
      return next === state
        ? UNCHANGED(state)
        : { state: next, outcome: "moved" };
    }
    case "jump": {
      const index = state.entries.findIndex((e) => e.key === op.key);
      if (index === -1) return UNCHANGED(state);
      return { state: jump(state, index), outcome: "moved" };
    }
    case "refused": {
      if (!state.entries.some((e) => e.key === op.key)) return UNCHANGED(state);
      const marked = markRefused(state, op.key);
      if (marked.mix !== null || currentEntry(marked)?.key !== op.key) {
        return { state: marked, outcome: "moved" };
      }
      const r = advance(marked, autoplay);
      return { state: r.state, outcome: r.kind };
    }
  }
}

/** The active page after a page's op, or `unchanged`. `now`: epoch ms. */
export function applyPlayerOp(
  active: ActivePlayer | null,
  pageId: string,
  op: PlayerOp,
  now: number,
): { kind: "changed"; active: ActivePlayer } | { kind: "unchanged" } {
  switch (op.kind) {
    case "report":
      // A page that is not the active one saying it is paused says nothing
      // about the music: it must not take the active place from a page that
      // plays (the page that stopped as another took over).
      if (!op.playing && active !== null && active.pageId !== pageId) {
        return { kind: "unchanged" };
      }
      return {
        kind: "changed",
        active: {
          pageId,
          device: op.device,
          playing: op.playing,
          position: {
            key: op.key,
            seconds: op.seconds,
            at: now,
            duration: op.duration,
          },
          changedBy: pageId,
        },
      };
    case "set-playing": {
      if (active === null || active.playing === op.playing) {
        return { kind: "unchanged" };
      }
      return {
        kind: "changed",
        active: {
          ...active,
          playing: op.playing,
          position: {
            ...active.position,
            seconds: positionAt(active, now),
            at: now,
          },
          changedBy: pageId,
        },
      };
    }
    case "release":
      if (active?.pageId !== pageId) return { kind: "unchanged" };
      return {
        kind: "changed",
        active: {
          ...active,
          playing: false,
          position: {
            key: op.key,
            seconds: op.seconds,
            at: now,
            duration: op.duration,
          },
          changedBy: pageId,
        },
      };
  }
}

/**
 * Who wrote an active record the server changed itself — the playing page's
 * connection gone (`applyPageGone`). No page has this id, so the page, if it
 * comes back, follows the record as another page's word: it pauses.
 */
export const SERVER_CHANGED_BY = "server";

/**
 * The active page after the server lost page `pageId`'s live connection (its
 * presence subscription ended past the reconnect linger: the page crashed,
 * lost its network, or its machine slept): if it was playing, it now reads
 * paused where its song had got to, so no other page shows "Playing on" a page
 * that is gone. Anything else is `unchanged`. `now`: epoch ms.
 */
export function applyPageGone(
  active: ActivePlayer | null,
  pageId: string,
  now: number,
): { kind: "changed"; active: ActivePlayer } | { kind: "unchanged" } {
  if (active === null || active.pageId !== pageId || !active.playing) {
    return { kind: "unchanged" };
  }
  return {
    kind: "changed",
    active: {
      ...active,
      playing: false,
      position: {
        ...active.position,
        seconds: positionAt(active, now),
        at: now,
      },
      changedBy: SERVER_CHANGED_BY,
    },
  };
}

/**
 * Where the active page's song is at `now` (epoch ms): its reported position,
 * plus the time since while it plays.
 */
export function positionAt(active: ActivePlayer, now: number): number {
  const { seconds, at } = active.position;
  return active.playing ? seconds + Math.max(0, now - at) / 1000 : seconds;
}

/** The window of `state` the live value serves: around the entry playing. */
export function queueWindowOf(state: QueueState): QueueWindow {
  const from = Math.max(0, state.index - WINDOW_BEFORE);
  const to = Math.min(
    state.entries.length,
    Math.max(0, state.index) + WINDOW_AFTER,
  );
  return {
    entries: state.entries.slice(from, to).map((e) => ({ ...e })),
    offset: from,
    total: state.entries.length,
    index: state.index,
    source: state.source,
    mix: state.mix,
  };
}

/** The entry playing in a served window, or null (an empty queue). */
export function currentOfWindow(
  queue: QueueWindow,
): QueueWindow["entries"][number] | null {
  return queue.entries[queue.index - queue.offset] ?? null;
}
