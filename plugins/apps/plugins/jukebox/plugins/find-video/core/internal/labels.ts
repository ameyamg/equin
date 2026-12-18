import type { RankTerm } from "@plugins/integrations/plugins/youtube/plugins/song-videos/core";

/** Up to this share of a video title's words may be neither the song's nor the artist's for "Same title". */
const SAME_TITLE_EXTRA_MAX = 0.34;

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * What a person reads about a match, from the ranking's terms: "Same title"
 * (every word of the song's title, few others), "Artist's channel" / "Art
 * track", "Official audio" / "Official video", each version term the song's
 * own name lacks ("Live", "Cover", "Remix"…) and "Different length". The
 * order is the ranking's.
 */
export function matchLabels(terms: readonly RankTerm[]): string[] {
  const extra = terms.find((t) => t.kind === "extra-words");
  const extraShare = extra?.kind === "extra-words" ? extra.share : 0;
  const labels: string[] = [];
  for (const t of terms) {
    switch (t.kind) {
      case "title":
        if (t.share === 1 && extraShare <= SAME_TITLE_EXTRA_MAX) {
          labels.push("Same title");
        }
        break;
      case "artist-channel":
        labels.push("Artist's channel");
        break;
      case "art-track":
        labels.push("Art track");
        break;
      case "official-audio":
        labels.push("Official audio");
        break;
      case "official-video":
        labels.push("Official video");
        break;
      case "version":
        labels.push(capitalize(t.term));
        break;
      case "duration-outlier":
        labels.push("Different length");
        break;
      case "human-synced":
        labels.push("Synced by a person");
        break;
      case "artist":
      case "extra-words":
      case "views":
      case "position":
        break;
    }
  }
  return labels;
}

/** Whether the artist posted it: their verified / VEVO channel, or their "- Topic" art track. */
export function isArtistChannel(terms: readonly RankTerm[]): boolean {
  return terms.some(
    (t) => t.kind === "artist-channel" || t.kind === "art-track",
  );
}
