import { describe, expect, test } from "bun:test";
import { suggestArtist } from "./inbox";

const daft = { id: "jart-1", nameKey: "daft punk" };
const daftOnly = { id: "jart-2", nameKey: "daft" };
const ab = { id: "jart-3", nameKey: "ab" };
const artists = [daftOnly, daft, ab];

describe("suggestArtist", () => {
  test("a song's own artist wins", () => {
    expect(
      suggestArtist(
        { title: "Daft Punk - One More Time", artistId: "jart-3" },
        artists,
      ),
    ).toEqual({ artist: ab, why: "artist" });
  });

  test("the longest artist named in the title, as whole words", () => {
    expect(
      suggestArtist(
        { title: "DAFT-PUNK — Around the World", artistId: null },
        artists,
      ),
    ).toEqual({ artist: daft, why: "title" });
    expect(
      suggestArtist({ title: "Daftly done", artistId: null }, artists),
    ).toBeNull();
  });

  test("a key shorter than three letters is never looked for", () => {
    expect(
      suggestArtist({ title: "Ab ab ab", artistId: null }, artists),
    ).toBeNull();
  });
});
