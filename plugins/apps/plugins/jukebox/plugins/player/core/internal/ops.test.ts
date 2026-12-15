import { describe, expect, it } from "bun:test";
import {
  applyPageGone,
  applyPlayerOp,
  applyQueueOp,
  currentOfWindow,
  positionAt,
  queueWindowOf,
  SERVER_CHANGED_BY,
} from "./ops";
import { currentEntry, EMPTY_QUEUE, playList, type QueueSong } from "./queue";
import { WINDOW_AFTER, WINDOW_BEFORE, type ActivePlayer } from "./schema";

const song = (n: number): QueueSong => ({
  id: `jsong-${n}`,
  title: `Song ${n}`,
  artist: null,
  youtubeId: `vid${n}`.padEnd(11, "x"),
});
const songs = (n: number) => Array.from({ length: n }, (_, i) => song(i + 1));
const three = playList(EMPTY_QUEUE, songs(3), 0, {
  name: "Electro",
  href: null,
});

describe("applyQueueOp", () => {
  it("next moves on from the entry it names, once", () => {
    const from = currentEntry(three)!.key;
    const once = applyQueueOp(three, { kind: "next", from }, true);
    expect(once.outcome).toBe("moved");
    expect(currentEntry(once.state)?.song.id).toBe("jsong-2");
    // The same Next again (another page, a double click): no second step.
    const twice = applyQueueOp(once.state, { kind: "next", from }, true);
    expect(twice.outcome).toBe("unchanged");
    expect(twice.state).toBe(once.state);
  });

  it("next past the end: the Mix with autoplay, the end without", () => {
    const last = applyQueueOp(three, { kind: "jump", key: 2 }, true).state;
    expect(applyQueueOp(last, { kind: "next", from: 2 }, true).outcome).toBe(
      "mix",
    );
    expect(applyQueueOp(last, { kind: "next", from: 2 }, false).outcome).toBe(
      "end",
    );
  });

  it("next in the Mix leaves the queue to the player", () => {
    const last = applyQueueOp(three, { kind: "jump", key: 2 }, true).state;
    const mix = applyQueueOp(last, { kind: "next", from: 2 }, true).state;
    expect(mix.mix).not.toBeNull();
    expect(applyQueueOp(mix, { kind: "next", from: 2 }, true).outcome).toBe(
      "unchanged",
    );
  });

  it("previous only from the entry it names, and not before the first", () => {
    const second = applyQueueOp(three, { kind: "jump", key: 1 }, true).state;
    expect(
      applyQueueOp(second, { kind: "previous", from: 0 }, true).outcome,
    ).toBe("unchanged");
    const back = applyQueueOp(second, { kind: "previous", from: 1 }, true);
    expect(currentEntry(back.state)?.key).toBe(0);
    expect(
      applyQueueOp(back.state, { kind: "previous", from: 0 }, true).outcome,
    ).toBe("unchanged");
  });

  it("jump by key; a key no longer queued is a no-op", () => {
    const r = applyQueueOp(three, { kind: "jump", key: 2 }, true);
    expect(currentEntry(r.state)?.song.id).toBe("jsong-3");
    const replaced = playList(three, songs(2), 0, null); // keys 3, 4
    expect(applyQueueOp(replaced, { kind: "jump", key: 2 }, true).outcome).toBe(
      "unchanged",
    );
  });

  it("refused marks the entry and moves past it when it plays", () => {
    const r = applyQueueOp(three, { kind: "refused", key: 0 }, true);
    expect(r.state.entries[0]!.refused).toBe(true);
    expect(currentEntry(r.state)?.key).toBe(1);
    // An entry not playing is marked only.
    const later = applyQueueOp(three, { kind: "refused", key: 2 }, true);
    expect(later.state.entries[2]!.refused).toBe(true);
    expect(currentEntry(later.state)?.key).toBe(0);
  });

  it("play-list and enqueue go through the reducer", () => {
    const r = applyQueueOp(
      EMPTY_QUEUE,
      { kind: "play-list", songs: songs(2), start: 1, source: null },
      true,
    );
    expect(currentEntry(r.state)?.song.id).toBe("jsong-2");
    const q = applyQueueOp(
      r.state,
      { kind: "enqueue", song: song(9), where: "end" },
      true,
    );
    expect(q.state.entries.at(-1)?.song.id).toBe("jsong-9");
  });
});

describe("queueWindowOf", () => {
  it("serves a window around the entry playing", () => {
    const big = playList(EMPTY_QUEUE, songs(1000), 500, null);
    const w = queueWindowOf(big);
    expect(w.total).toBe(1000);
    expect(w.offset).toBe(500 - WINDOW_BEFORE);
    expect(w.entries).toHaveLength(WINDOW_BEFORE + WINDOW_AFTER);
    expect(currentOfWindow(w)?.song.id).toBe("jsong-501");
  });
  it("an empty queue serves nothing", () => {
    const w = queueWindowOf(EMPTY_QUEUE);
    expect(w.entries).toEqual([]);
    expect(currentOfWindow(w)).toBeNull();
  });
});

const playingA: ActivePlayer = {
  pageId: "a",
  device: "Chrome on macOS",
  playing: true,
  position: { key: 0, seconds: 10, at: 1_000, duration: 200 },
  changedBy: "a",
};

describe("applyPlayerOp", () => {
  it("a page playing becomes the active page", () => {
    const r = applyPlayerOp(
      playingA,
      "b",
      {
        kind: "report",
        device: "Safari on iPhone",
        playing: true,
        key: 0,
        seconds: 12,
        duration: 240,
      },
      2_000,
    );
    expect(r).toEqual({
      kind: "changed",
      active: {
        pageId: "b",
        device: "Safari on iPhone",
        playing: true,
        position: { key: 0, seconds: 12, at: 2_000, duration: 240 },
        changedBy: "b",
      },
    });
  });

  it("a page that is not the active one saying it paused changes nothing", () => {
    const r = applyPlayerOp(
      playingA,
      "b",
      {
        kind: "report",
        device: "x",
        playing: false,
        key: 0,
        seconds: 3,
        duration: null,
      },
      2_000,
    );
    expect(r.kind).toBe("unchanged");
  });

  it("a remote pause keeps where the song got to", () => {
    const r = applyPlayerOp(
      playingA,
      "b",
      { kind: "set-playing", playing: false },
      5_000,
    );
    expect(r).toEqual({
      kind: "changed",
      active: {
        ...playingA,
        playing: false,
        position: { key: 0, seconds: 14, at: 5_000, duration: 200 },
        changedBy: "b",
      },
    });
    expect(
      applyPlayerOp(null, "b", { kind: "set-playing", playing: false }, 0).kind,
    ).toBe("unchanged");
  });

  it("only the active page releases its place", () => {
    expect(
      applyPlayerOp(
        playingA,
        "b",
        { kind: "release", key: 0, seconds: 1, duration: 200 },
        0,
      ).kind,
    ).toBe("unchanged");
    const r = applyPlayerOp(
      playingA,
      "a",
      { kind: "release", key: 0, seconds: 20, duration: 200 },
      9_000,
    );
    expect(r.kind === "changed" && r.active.playing).toBe(false);
  });

  it("positionAt adds the time since while playing", () => {
    expect(positionAt(playingA, 3_000)).toBe(12);
    expect(positionAt({ ...playingA, playing: false }, 3_000)).toBe(10);
  });
});

describe("applyPageGone", () => {
  const playing: ActivePlayer = {
    pageId: "a",
    device: "Chrome on macOS",
    playing: true,
    position: { key: 3, seconds: 10, at: 1_000, duration: 200 },
    changedBy: "a",
  };

  it("the playing page gone reads paused where its song got to, written by the server", () => {
    const r = applyPageGone(playing, "a", 4_000);
    expect(r).toEqual({
      kind: "changed",
      active: {
        ...playing,
        playing: false,
        position: { key: 3, seconds: 13, at: 4_000, duration: 200 },
        changedBy: SERVER_CHANGED_BY,
      },
    });
  });

  it("another page gone, a paused page gone, or no page: unchanged", () => {
    expect(applyPageGone(playing, "b", 4_000).kind).toBe("unchanged");
    expect(applyPageGone({ ...playing, playing: false }, "a", 4_000).kind).toBe(
      "unchanged",
    );
    expect(applyPageGone(null, "a", 4_000).kind).toBe("unchanged");
  });
});
