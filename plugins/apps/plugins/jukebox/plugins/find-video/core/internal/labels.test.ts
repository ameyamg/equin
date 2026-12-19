import { describe, expect, test } from "bun:test";
import { rankCandidates } from "@plugins/integrations/plugins/youtube/plugins/song-videos/core";
import { isArtistChannel, matchLabels } from "./labels";

const candidate = (
  videoId: string,
  title: string,
  channel: string,
  extra: { verified?: boolean; durationSec?: number } = {},
) => ({
  videoId,
  title,
  channel,
  durationSec: extra.durationSec ?? 200,
  viewCount: 1000,
  channelVerified: extra.verified ?? false,
  artTrack: false,
  sources: [{ source: "youtube-search", evidence: "search" as const, rank: 0 }],
});

describe("matchLabels", () => {
  const ranked = rankCandidates({ artist: "Madonna", title: "Like a Prayer" }, [
    candidate("aaaaaaaaaaa", "Madonna - Like A Prayer", "Madonna", {
      verified: true,
    }),
    candidate("bbbbbbbbbbb", "Like a Prayer (Live in Rome) cover", "Someone"),
    candidate("ccccccccccc", "Madonna - Like a Prayer", "Fan", {
      durationSec: 900,
    }),
  ]);
  const byId = new Map(ranked.map((c) => [c.videoId, c]));

  test("the artist's own upload of the same title", () => {
    const c = byId.get("aaaaaaaaaaa")!;
    expect(matchLabels(c.terms)).toEqual(["Same title", "Artist's channel"]);
    expect(isArtistChannel(c.terms)).toBe(true);
  });

  test("another version names its terms", () => {
    const c = byId.get("bbbbbbbbbbb")!;
    // The parenthetical is dropped from the title match: the song's own words, two versions.
    expect(matchLabels(c.terms)).toEqual(["Same title", "Live", "Cover"]);
    expect(isArtistChannel(c.terms)).toBe(false);
  });

  test("a length far off the others is not labelled: the song's own length is not known", () => {
    const c = byId.get("ccccccccccc")!;
    expect(c.terms.some((t) => t.kind === "duration-outlier")).toBe(true);
    expect(matchLabels(c.terms)).toEqual(["Same title"]);
  });
});

describe("matchLabels with the song's own length", () => {
  const ranked = rankCandidates(
    { artist: "Madonna", title: "Like a Prayer", durationSec: 340 },
    [
      candidate("aaaaaaaaaaa", "Madonna - Like A Prayer", "Fan", {
        durationSec: 341,
      }),
      candidate("bbbbbbbbbbb", "Madonna - Like A Prayer", "Fan", {
        durationSec: 900,
      }),
      candidate("ccccccccccc", "Madonna - Like A Prayer", "Fan", {
        durationSec: 200,
      }),
    ],
  );
  const byId = new Map(ranked.map((c) => [c.videoId, c]));

  test("a length close to the song's says nothing; a far one says which way", () => {
    expect(matchLabels(byId.get("aaaaaaaaaaa")!.terms)).toEqual(["Same title"]);
    expect(matchLabels(byId.get("bbbbbbbbbbb")!.terms)).toEqual([
      "Same title",
      "Longer",
    ]);
    expect(matchLabels(byId.get("ccccccccccc")!.terms)).toEqual([
      "Same title",
      "Shorter",
    ]);
  });
});
