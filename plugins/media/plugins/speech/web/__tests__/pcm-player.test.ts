import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PcmPlayer, type PlayerContext } from "../internal/pcm-player";
import { FakeAudio, frame } from "./fake-audio";

const RATE = 24_000;

function setup(pace = 1) {
  const audio = new FakeAudio(RATE);
  const played: string[] = [];
  const started: [string, number][] = [];
  const player = new PcmPlayer(audio as unknown as PlayerContext, {
    sampleRate: RATE,
    pauseMs: { clause: 100, sentence: 250 },
    pace,
    prebufferMs: 160,
    stallMs: 300,
    onChange: () => {},
    onStarted: (id, inMs) => started.push([id, Math.round(inMs)]),
    onPlayed: (id) => played.push(id),
  });
  return { audio, player, played, started };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("PcmPlayer", () => {
  it("starts an utterance once it holds the prebuffer, then plays frames back to back", () => {
    const { audio, player } = setup();
    player.expect("a", "sentence");
    player.push("a", frame(80, RATE));
    expect(audio.all).toHaveLength(0);
    player.push("a", frame(80, RATE));
    expect(audio.all.map((s) => s.startAt)).toEqual([0.02, 0.1]);
    // Playing on: the next frame goes right behind, without waiting.
    player.push("a", frame(80, RATE));
    expect(audio.all[2]?.startAt).toBeCloseTo(0.18);
    expect(player.snapshot().now).toEqual({
      id: "a",
      playedMs: 0,
      durationMs: null,
      pace: 1,
    });
  });

  it("leaves the gap between utterances and reports each as played", () => {
    const { audio, player, played, started } = setup();
    player.expect("a", "sentence");
    player.expect("b", "sentence");
    player.push("a", frame(80, RATE));
    player.end("a");
    // b is ready before a ends: scheduled after a and the gap.
    player.push("b", frame(80, RATE));
    player.end("b");
    expect(audio.all.map((s) => s.startAt)).toEqual([0.02, 0.35]);
    expect(started).toEqual([
      ["a", 20],
      ["b", 350],
    ]);
    expect(player.snapshot().waiting).toEqual(["b"]);
    audio.advance(100);
    expect(played).toEqual(["a"]);
    expect(player.snapshot().now?.id).toBe("b");
    audio.advance(400);
    expect(played).toEqual(["a", "b"]);
    expect(player.idle).toBe(true);
  });

  it("marks a dry spell with audio owed as stalled, and rebuffers more after it", () => {
    const { audio, player } = setup();
    player.expect("a", "sentence");
    player.push("a", frame(160, RATE));
    audio.advance(200); // the frame played out, the voice is late
    expect(player.snapshot().stalled).toBe(false);
    vi.advanceTimersByTime(300);
    expect(player.snapshot().stalled).toBe(true);
    expect(player.snapshot().now).toEqual({
      id: "a",
      playedMs: 160,
      durationMs: null,
      pace: 1,
    });
    // It now waits for twice the prebuffer before playing on.
    player.push("a", frame(160, RATE));
    expect(audio.all).toHaveLength(1);
    player.push("a", frame(160, RATE));
    expect(audio.all).toHaveLength(3);
    expect(player.snapshot().stalled).toBe(false);
  });

  it("is not stalled with nothing owed", () => {
    const { audio, player } = setup();
    player.expect("a", "sentence");
    player.push("a", frame(80, RATE));
    player.end("a");
    audio.advance(200);
    vi.advanceTimersByTime(1000);
    expect(player.snapshot()).toEqual({
      now: null,
      waiting: [],
      stalled: false,
    });
  });

  it("stop silences at once and says what was heard", () => {
    const { audio, player, played } = setup();
    player.expect("a", "sentence");
    player.expect("b", "sentence");
    player.push("a", frame(400, RATE));
    audio.advance(120); // 100 ms of a heard (it starts at 20 ms)
    const stopped = player.stop();
    expect(stopped.cut?.id).toBe("a");
    expect(stopped.cut?.playedMs).toBeCloseTo(100);
    expect(stopped.dropped).toEqual(["b"]);
    expect(audio.all.every((s) => s.stopped)).toBe(true);
    audio.advance(1000);
    expect(played).toEqual([]);
    // The next utterance plays as from silence.
    player.expect("c", "sentence");
    player.push("c", frame(80, RATE));
    player.end("c");
    expect(audio.all.at(-1)?.startAt).toBeCloseTo(1.14);
  });

  it("a stop owes no pause: what is said right after starts at once", () => {
    const { audio, player } = setup();
    player.expect("a", "sentence");
    player.push("a", frame(400, RATE));
    audio.advance(120);
    player.stop();
    // Said again from another sentence (a reader jumping in the reply).
    player.expect("b", "sentence");
    player.push("b", frame(200, RATE));
    // Not 400 ms after the stop (a sentence's pause): the lead only.
    expect(audio.all.at(-1)?.startAt).toBeCloseTo(0.14);
  });

  it("remake: wholly made utterances play on, the rest is heard again from its start", () => {
    const { audio, player, played } = setup();
    player.expect("a", "sentence");
    player.expect("b", "sentence");
    player.expect("c", "sentence");
    player.push("a", frame(160, RATE));
    player.end("a");
    player.push("b", frame(400, RATE));
    // a plays out, b is being heard (100 ms of it) when the voice is lost.
    audio.advance(20 + 160 + 250 + 100);
    expect(played).toEqual(["a"]);
    expect(player.snapshot().now?.id).toBe("b");
    const scheduledB = audio.all.filter((s) => !s.stopped && s.startAt! > 0.2);
    expect(player.remake()).toEqual(["b", "c"]);
    expect(scheduledB.every((s) => s.stopped)).toBe(true);
    expect(player.snapshot().now).toBeNull();
    expect(player.snapshot().waiting).toEqual(["b", "c"]);
    // The new session makes b again: heard from its start, nothing doubled.
    const before = audio.all.length;
    player.push("b", frame(80, RATE));
    player.end("b");
    expect(audio.all.length).toBe(before + 1);
    audio.advance(500);
    expect(played).toEqual(["a", "b"]);
    expect(player.snapshot().waiting).toEqual(["c"]);
  });

  it("remake leaves a wholly made utterance playing", () => {
    const { audio, player, played } = setup();
    player.expect("a", "sentence");
    player.push("a", frame(400, RATE));
    player.end("a");
    audio.advance(100);
    expect(player.remake()).toEqual([]);
    expect(audio.all.some((s) => s.stopped)).toBe(false);
    audio.advance(400);
    expect(played).toEqual(["a"]);
  });

  it("an utterance with no audio is played at once", () => {
    const { player, played } = setup();
    player.expect("a", "sentence");
    player.end("a");
    expect(played).toEqual(["a"]);
  });

  it("leaves a shorter pause after a clause than after a sentence", () => {
    const { audio, player } = setup();
    player.expect("a", "clause");
    player.expect("b", "sentence");
    player.expect("c", "sentence");
    for (const id of ["a", "b", "c"]) {
      player.push(id, frame(80, RATE));
      player.end(id);
    }
    expect(audio.all.map((s) => s.startAt)).toEqual([0.02, 0.2, 0.53]);
  });

  it("plays at a pace: shorter audio, shorter pauses, heard time reported", () => {
    const { audio, player, played } = setup(1.25);
    player.expect("a", "sentence");
    player.expect("b", "sentence");
    for (let i = 0; i < 10; i++) player.push("a", frame(80, RATE));
    player.end("a");
    player.push("b", frame(80, RATE));
    player.end("b");
    const lengthMs = (s: (typeof audio.all)[number]) =>
      ((s.buffer?.length ?? 0) / RATE) * 1000;
    const aSources = audio.all.filter((s) => s.startAt! < 0.7);
    const aMs = aSources.reduce((n, s) => n + lengthMs(s), 0);
    expect(aMs).toBeCloseTo(800 / 1.25, 0);
    expect(player.snapshot().now?.durationMs).toBeCloseTo(640, 0);
    // b behind a and the pause, divided by the pace.
    const bFirst = audio.all.find((s) => s.startAt! >= 0.7);
    expect(bFirst?.startAt).toBeCloseTo(0.02 + 0.64 + 0.25 / 1.25);
    // Halfway through, the heard position is half the heard length.
    audio.advance(20 + 320);
    const now = player.snapshot().now!;
    expect(now.playedMs / now.durationMs!).toBeGreaterThan(0.35);
    expect(now.playedMs / now.durationMs!).toBeLessThanOrEqual(0.5);
    // A stop says what was heard, in heard time.
    audio.advance(100);
    expect(player.stop().cut?.playedMs).toBeCloseTo(420, 0);
    expect(played).toEqual([]);
  });

  it("a new pace is heard from the next utterance on", () => {
    const { audio, player, started } = setup();
    player.expect("a", "sentence");
    player.expect("b", "sentence");
    for (let i = 0; i < 5; i++) player.push("a", frame(80, RATE));
    player.end("a");
    for (let i = 0; i < 5; i++) player.push("b", frame(80, RATE));
    player.end("b");
    const aSources = audio.all.slice(0, 5);
    const bOld = audio.all.slice(5);
    audio.advance(100); // a is being heard, b is scheduled behind it
    player.setPace(1.5);
    // a plays on untouched; b is played again at the new pace.
    expect(aSources.every((s) => !s.stopped)).toBe(true);
    expect(bOld.every((s) => s.stopped)).toBe(true);
    const bNew = audio.all.slice(5 + bOld.length);
    const bMs = bNew.reduce(
      (n, s) => n + ((s.buffer?.length ?? 0) / RATE) * 1000,
      0,
    );
    expect(bMs).toBeCloseTo(400 / 1.5, 0);
    expect(bNew[0]?.startAt).toBeCloseTo(0.02 + 0.4 + 0.25 / 1.5);
    // b is announced once.
    expect(started.map(([id]) => id)).toEqual(["a", "b"]);
    audio.advance(2000);
    expect(player.idle).toBe(true);
  });

  it("ducks the voice and brings it back up; a stop leaves the next sentence at full level", () => {
    const { audio, player } = setup();
    const out = audio.gains[0]!;
    player.expect("a", "sentence");
    player.push("a", frame(200, RATE));
    player.duck(true);
    expect(out.gain.value).toBeCloseTo(0.2);
    expect(player.isDucked).toBe(true);
    player.duck(false);
    expect(out.gain.value).toBe(1);
    player.duck(true);
    player.stop();
    expect(out.gain.value).toBe(1);
    expect(player.isDucked).toBe(false);
  });
});
