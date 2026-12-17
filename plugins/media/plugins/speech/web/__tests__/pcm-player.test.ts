import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PcmPlayer, type PlayerContext } from "../internal/pcm-player";
import { FakeAudio, frame } from "./fake-audio";

const RATE = 24_000;

function setup() {
  const audio = new FakeAudio(RATE);
  const played: string[] = [];
  const started: [string, number][] = [];
  const player = new PcmPlayer(audio as unknown as PlayerContext, {
    sampleRate: RATE,
    gapMs: 250,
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
    player.expect("a");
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
    });
  });

  it("leaves the gap between utterances and reports each as played", () => {
    const { audio, player, played, started } = setup();
    player.expect("a");
    player.expect("b");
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
    player.expect("a");
    player.push("a", frame(160, RATE));
    audio.advance(200); // the frame played out, the voice is late
    expect(player.snapshot().stalled).toBe(false);
    vi.advanceTimersByTime(300);
    expect(player.snapshot().stalled).toBe(true);
    expect(player.snapshot().now).toEqual({
      id: "a",
      playedMs: 160,
      durationMs: null,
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
    player.expect("a");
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
    player.expect("a");
    player.expect("b");
    player.push("a", frame(400, RATE));
    audio.advance(120); // 100 ms of a heard (it starts at 20 ms)
    const stopped = player.stop();
    expect(stopped.cut?.id).toBe("a");
    expect(stopped.cut?.playedMs).toBeCloseTo(100);
    expect(stopped.dropped).toEqual(["b"]);
    expect(audio.all.every((s) => s.stopped)).toBe(true);
    audio.advance(1000);
    expect(played).toEqual([]);
    // The next utterance plays after the gap from the stop.
    player.expect("c");
    player.push("c", frame(80, RATE));
    player.end("c");
    expect(audio.all.at(-1)?.startAt).toBeCloseTo(1.14);
  });

  it("an utterance with no audio is played at once", () => {
    const { player, played } = setup();
    player.expect("a");
    player.end("a");
    expect(played).toEqual(["a"]);
  });
});
