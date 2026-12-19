import { describe, expect, test } from "bun:test";
import { songLengthClock } from "./song-length";

describe("songLengthClock", () => {
  test("minutes and seconds, hours when there are", () => {
    expect(songLengthClock(187_000)).toBe("3:07");
    expect(songLengthClock(59_600)).toBe("1:00");
    expect(songLengthClock(3_727_000)).toBe("1:02:07");
  });
});
