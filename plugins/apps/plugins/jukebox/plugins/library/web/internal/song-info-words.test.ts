import { describe, expect, test } from "bun:test";
import {
  agoInWords,
  bareLink,
  oembedWords,
  playerWords,
  plural,
} from "./song-info-words";

const now = new Date("2026-12-18T12:00:00Z");
const daysAgo = (n: number) => new Date(now.getTime() - n * 864e5);

describe("agoInWords", () => {
  test("calendar days, not 24-hour windows", () => {
    const evening = new Date(2026, 11, 17, 23, 0);
    const morning = new Date(2026, 11, 18, 8, 0);
    expect(agoInWords(evening, morning)).toBe("yesterday");
    expect(agoInWords(new Date(2026, 11, 18, 1, 0), morning)).toBe("today");
  });
  test("just under a year reads a year", () => {
    expect(agoInWords(daysAgo(355), now)).toBe("a year ago");
  });
  test("days, months, years", () => {
    expect(agoInWords(daysAgo(0), now)).toBe("today");
    expect(agoInWords(daysAgo(1), now)).toBe("yesterday");
    expect(agoInWords(daysAgo(15), now)).toBe("15 days ago");
    expect(agoInWords(daysAgo(90), now)).toBe("3 months ago");
    expect(agoInWords(daysAgo(400), now)).toBe("a year ago");
    expect(agoInWords(daysAgo(8 * 365), now)).toBe("8 years ago");
  });
});

describe("verdicts", () => {
  test("player and oEmbed verdicts in words", () => {
    expect(playerWords("gone")).toBe("video not found");
    expect(playerWords("not-embeddable")).toBe("embedding off");
    expect(oembedWords("ok")).toBe("found");
    expect(oembedWords("gone")).toBe("not found");
    expect(oembedWords(null)).toBe("says nothing about the video");
  });
});

test("plural and bareLink", () => {
  expect(plural(1, "play")).toBe("1 play");
  expect(plural(0, "skip")).toBe("0 skips");
  expect(bareLink("https://www.youtube.com/watch?v=x")).toBe(
    "youtube.com/watch?v=x",
  );
});
