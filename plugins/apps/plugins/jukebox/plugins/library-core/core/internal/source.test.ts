import { describe, expect, test } from "bun:test";
import { songSourceOf } from "./source";

describe("songSourceOf", () => {
  test("a YouTube link carries its video id", () => {
    expect(songSourceOf("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual(
      {
        source: "youtube",
        youtubeId: "dQw4w9WgXcQ",
      },
    );
    expect(songSourceOf("https://youtu.be/dQw4w9WgXcQ")).toEqual({
      source: "youtube",
      youtubeId: "dQw4w9WgXcQ",
    });
  });
  test("another site is named by its registrable label", () => {
    expect(songSourceOf("https://soundcloud.com/a/b")?.source).toBe(
      "soundcloud",
    );
    expect(songSourceOf("https://artist.bandcamp.com/track/x")?.source).toBe(
      "bandcamp",
    );
    expect(songSourceOf("https://open.spotify.com/track/1")?.source).toBe(
      "spotify",
    );
  });
  test("a string that is no URL has no source", () => {
    expect(songSourceOf("not a url")).toBeNull();
  });
});
