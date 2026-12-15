import { describe, expect, it } from "bun:test";
import {
  advance,
  currentEntry,
  EMPTY_QUEUE,
  enqueue,
  jump,
  markRefused,
  playList,
  previous,
  type QueueSong,
} from "./queue";

const song = (n: number): QueueSong => ({
  id: `jsong-${n}`,
  title: `Song ${n}`,
  artist: null,
  youtubeId: `vid${n}`.padEnd(11, "x"),
});
const three = [song(1), song(2), song(3)];

describe("playList", () => {
  it("starts at the given song, with its source", () => {
    const s = playList(EMPTY_QUEUE, three, 1, {
      name: "Electro",
      href: "/jukebox/tag/t1",
    });
    expect(currentEntry(s)?.song.id).toBe("jsong-2");
    expect(s.source).toEqual({ name: "Electro", href: "/jukebox/tag/t1" });
    expect(s.mix).toBeNull();
  });
  it("refuses an empty list or a start outside it", () => {
    expect(() => playList(EMPTY_QUEUE, [], 0, null)).toThrow();
    expect(() => playList(EMPTY_QUEUE, three, 3, null)).toThrow();
  });
  it("gives every entry a fresh key", () => {
    const a = playList(EMPTY_QUEUE, three, 0, null);
    const b = playList(a, three, 0, null);
    expect(b.entries.map((e) => e.key)).toEqual([3, 4, 5]);
  });
});

describe("advance", () => {
  it("moves to the next entry", () => {
    const r = advance(playList(EMPTY_QUEUE, three, 0, null), true);
    expect(r.kind).toBe("moved");
    expect(currentEntry(r.state)?.song.id).toBe("jsong-2");
  });
  it("skips refused entries", () => {
    let s = playList(EMPTY_QUEUE, three, 0, null);
    s = markRefused(s, s.entries[1]!.key);
    const r = advance(s, true);
    expect(currentEntry(r.state)?.song.id).toBe("jsong-3");
  });
  it("hands over to the Mix after the last song with autoplay", () => {
    const r = advance(playList(EMPTY_QUEUE, three, 2, null), true);
    expect(r.kind).toBe("mix");
    expect(r.state.mix?.seed.id).toBe("jsong-3");
  });
  it("seeds the Mix with the last song that played, not a refused one", () => {
    let s = playList(EMPTY_QUEUE, three, 2, null);
    s = markRefused(s, s.entries[2]!.key);
    const r = advance(s, true);
    expect(r.state.mix?.seed.id).toBe("jsong-2");
  });
  it("ends without autoplay", () => {
    const r = advance(playList(EMPTY_QUEUE, three, 2, null), false);
    expect(r.kind).toBe("end");
    expect(r.state.mix).toBeNull();
  });
  it("is not for the Mix", () => {
    const { state } = advance(playList(EMPTY_QUEUE, three, 2, null), true);
    expect(() => advance(state, true)).toThrow();
  });
});

describe("previous", () => {
  it("goes back, skipping refused entries, and stays at the first", () => {
    let s = playList(EMPTY_QUEUE, three, 2, null);
    s = markRefused(s, s.entries[1]!.key);
    s = previous(s);
    expect(currentEntry(s)?.song.id).toBe("jsong-1");
    expect(previous(s)).toBe(s);
  });
  it("leaves the Mix for the queue's last song", () => {
    const { state } = advance(playList(EMPTY_QUEUE, three, 2, null), true);
    const back = previous(state);
    expect(back.mix).toBeNull();
    expect(currentEntry(back)?.song.id).toBe("jsong-3");
  });
  it("leaves the Mix for its seed, never a refused last entry", () => {
    let s = playList(EMPTY_QUEUE, three, 1, null);
    s = markRefused(s, s.entries[2]!.key);
    const { state } = advance(s, true);
    expect(currentEntry(previous(state))?.song.id).toBe("jsong-2");
  });
});

describe("enqueue", () => {
  it("makes the queue on an empty one", () => {
    const s = enqueue(EMPTY_QUEUE, song(9), "end");
    expect(s.entries).toHaveLength(1);
    expect(s.index).toBe(0);
  });
  it("plays next right after the current entry", () => {
    const s = enqueue(playList(EMPTY_QUEUE, three, 0, null), song(9), "next");
    expect(s.entries.map((e) => e.song.id)).toEqual([
      "jsong-1",
      "jsong-9",
      "jsong-2",
      "jsong-3",
    ]);
    expect(s.index).toBe(0);
  });
  it("adds at the end", () => {
    const s = enqueue(playList(EMPTY_QUEUE, three, 0, null), song(9), "end");
    expect(s.entries.at(-1)?.song.id).toBe("jsong-9");
  });
  it("in the Mix, appends and plays it", () => {
    const { state } = advance(playList(EMPTY_QUEUE, three, 2, null), true);
    const s = enqueue(state, song(9), "end");
    expect(s.mix).toBeNull();
    expect(currentEntry(s)?.song.id).toBe("jsong-9");
  });
});

describe("jump", () => {
  it("plays the entry and leaves the Mix", () => {
    const { state } = advance(playList(EMPTY_QUEUE, three, 2, null), true);
    const s = jump(state, 0);
    expect(s.mix).toBeNull();
    expect(currentEntry(s)?.song.id).toBe("jsong-1");
    expect(() => jump(s, 5)).toThrow();
  });
});
