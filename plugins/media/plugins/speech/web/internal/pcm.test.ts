import { describe, expect, test } from "bun:test";
import { PcmEncoder } from "./pcm";

describe("PcmEncoder", () => {
  test("passes samples through at the same rate", () => {
    const enc = new PcmEncoder(16_000, 16_000);
    expect(
      Array.from(enc.encode(Float32Array.from([0, 0.5, -0.5, 1, -1]))),
    ).toEqual([0, 16384, -16384, 32767, -32768]);
  });

  test("averages each window when downsampling 48 kHz to 16 kHz", () => {
    const enc = new PcmEncoder(48_000, 16_000);
    const out = enc.encode(
      Float32Array.from([0.3, 0.3, 0.3, -0.6, -0.6, -0.6]),
    );
    expect(Array.from(out)).toEqual([
      Math.round(0.3 * 0x7fff),
      Math.round(-0.6 * 0x8000),
    ]);
  });

  test("a stream cut into frames encodes as the whole does", () => {
    const rate = 44_100;
    const input = Float32Array.from({ length: 4410 }, (_, i) =>
      Math.sin(i / 7),
    );
    const whole = new PcmEncoder(rate, 16_000).encode(input);
    const cut = new PcmEncoder(rate, 16_000);
    const parts: number[] = [];
    for (let i = 0; i < input.length; i += 333) {
      parts.push(...cut.encode(input.slice(i, i + 333)));
    }
    expect(parts).toEqual(Array.from(whole));
    expect(whole.length).toBe(1600);
  });

  test("refuses to upsample", () => {
    expect(() => new PcmEncoder(8_000, 16_000)).toThrow();
  });
});
