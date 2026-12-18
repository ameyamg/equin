import { describe, expect, test } from "bun:test";
import { TimeStretcher } from "./time-stretch";

const RATE = 24_000;

/** A voiced-like tone: 150 Hz and its 2nd and 3rd harmonics, `ms` long. */
function tone(ms: number, f0 = 150): Float32Array {
  const n = Math.round((ms / 1000) * RATE);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    out[i] =
      0.5 * Math.sin(2 * Math.PI * f0 * t) +
      0.25 * Math.sin(2 * Math.PI * 2 * f0 * t) +
      0.12 * Math.sin(2 * Math.PI * 3 * f0 * t);
  }
  return out;
}

/** Streams `input` in 80 ms frames, as the voice sends it. */
function stretch(
  input: Float32Array,
  pace: number,
  frameMs = 80,
): Float32Array {
  const s = new TimeStretcher(pace, RATE);
  const step = Math.round((frameMs / 1000) * RATE);
  const parts: Float32Array[] = [];
  for (let i = 0; i < input.length; i += step) {
    parts.push(s.push(input.subarray(i, i + step)));
  }
  parts.push(s.flush());
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** The fundamental, from the autocorrelation peak in 60–400 Hz. */
function pitch(x: Float32Array): number {
  const mid = x.subarray(
    Math.floor(x.length / 4),
    Math.floor((3 * x.length) / 4),
  );
  let best = 0;
  let bestLag = 0;
  for (let lag = Math.floor(RATE / 400); lag <= RATE / 60; lag++) {
    let sum = 0;
    for (let i = 0; i + lag < mid.length; i++) sum += mid[i]! * mid[i + lag]!;
    if (sum > best) {
      best = sum;
      bestLag = lag;
    }
  }
  return RATE / bestLag;
}

describe("TimeStretcher", () => {
  test("passes the input through untouched at pace 1", () => {
    const input = tone(400);
    expect(stretch(input, 1)).toEqual(input);
  });

  for (const pace of [0.8, 1.2, 1.5]) {
    test(`at ${pace}×: the length is the input's / pace, the pitch is kept`, () => {
      const input = tone(1000);
      const out = stretch(input, pace);
      expect(out.length).toBe(Math.round(input.length / pace));
      expect(pitch(out)).toBeCloseTo(150, -1);
      // No clicks: the waveform stays continuous (a tone's steps are small).
      let jump = 0;
      for (let i = 1; i < out.length; i++) {
        jump = Math.max(jump, Math.abs(out[i]! - out[i - 1]!));
      }
      expect(jump).toBeLessThan(0.1);
    });
  }

  test("the output does not depend on how the input was cut into frames", () => {
    const input = tone(700, 210);
    expect(stretch(input, 1.35, 80)).toEqual(stretch(input, 1.35, 33));
  });

  test("refuses a pace outside the range it holds its length in", () => {
    expect(() => new TimeStretcher(0, RATE)).toThrow();
    expect(() => new TimeStretcher(Number.NaN, RATE)).toThrow();
    expect(() => new TimeStretcher(3, RATE)).toThrow();
  });
});
