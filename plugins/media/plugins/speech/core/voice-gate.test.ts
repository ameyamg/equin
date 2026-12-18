import { describe, expect, test } from "bun:test";
import { NEW_VOICE_GATE, gateFrame, type VoiceGate } from "./voice-gate";

const db = (d: number) => 10 ** (d / 20);

/** Feeds `frames` (dBFS, 100 ms each) and answers which were voice. */
function run(frames: number[], gate: VoiceGate = NEW_VOICE_GATE) {
  const voiced: boolean[] = [];
  for (const d of frames) {
    const step = gateFrame(gate, db(d), 100);
    gate = step.gate;
    voiced.push(step.voice);
  }
  return { voiced, gate };
}

describe("gateFrame", () => {
  test("a voice over a quiet room is voice, the room is not", () => {
    const { voiced } = run([-62, -60, -61, -28, -25, -30, -61]);
    expect(voiced).toEqual([false, false, false, true, true, true, false]);
  });

  test("a loud room's noise is not voice once its floor is learnt — the fixed −40 dBFS held its pause open", () => {
    // 10 s of a fan at −36 dBFS (over the old fixed threshold), then a voice.
    const fan = Array.from({ length: 100 }, () => -36);
    const { voiced } = run([...fan, -20, -36]);
    expect(voiced.slice(-12, -2).every((v) => !v)).toBe(true);
    expect(voiced.at(-2)).toBe(true);
    expect(voiced.at(-1)).toBe(false);
  });

  test("a voice held for seconds stays voice: the floor rises only slowly", () => {
    const { voiced } = run([
      -60,
      -60,
      ...Array.from({ length: 40 }, () => -25),
    ]);
    expect(voiced.slice(2).every(Boolean)).toBe(true);
  });

  test("the floor falls at once to a quieter frame", () => {
    const { gate } = run([-30, -30, -65]);
    expect(gate.floor).toBeCloseTo(db(-65), 6);
  });

  test("never voice below the minimum, however quiet the room", () => {
    const { voiced } = run([-90, -90, -55]);
    expect(voiced[2]).toBe(false);
  });
});
