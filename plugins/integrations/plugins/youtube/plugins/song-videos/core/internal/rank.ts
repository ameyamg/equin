import type { SongQuery, VideoCandidate } from "./candidate";
import { foldText, keyTokens, normalizeSongKey } from "./song-key";

// ── Which video is the song's recording? ─────────────────────────────────────
//
// What is wanted is the studio recording: what a chord sheet transcribes, and
// what aligns best (a music video adds intros and skits, a live take moves the
// tempo and the arrangement). So the order is: a human-synced video first, then
// the label's art track ("<Artist> - Topic"), "Official Audio", the official
// video, and other uploads last — each only when its title and channel name the
// song. The weights are additive and documented one by one in `RANK_WEIGHTS`.

/** Each term of a candidate's score. Exported so tests and logs speak the same units. */
export const RANK_WEIGHTS = {
  /** × the share of the song title's words the video's title and channel hold. */
  titleMatch: 2,
  /** × the share of the artist's words they hold (1 when the channel IS the artist). */
  artistMatch: 1,
  /** − × the share of the video title's words that are neither the song's nor the artist's. */
  extraWords: 0.75,
  /** The label's auto-generated art track: the studio audio itself. */
  artTrack: 1,
  /** "Official Audio" in the title. */
  officialAudio: 0.7,
  /** "Official (Music) Video" in the title. */
  officialVideo: 0.5,
  /** Uploaded by the artist's own channel (verified or VEVO, named as the artist). */
  artistChannel: 0.3,
  /** − per version term (live, cover, remix…) the song's own name lacks. */
  versionTerm: 1,
  /** − when the duration is more than `DURATION_TOLERANCE` off the song's length (its own, else `songDuration`). */
  durationOutlier: 0.5,
  /** A person synced this song's chords to the video. */
  humanSynced: 2,
  /** + × log10(views) / 9: a tie-breaker, 1 billion views ≈ the full weight. */
  views: 0.2,
  /** − × the best position any source listed it at. */
  sourceRank: 0.02,
} as const;

/** How far off the song's length a duration may be before it is an outlier. */
export const DURATION_TOLERANCE = 0.25;
/** Fewer durations than this give no song length worth judging by. */
const MIN_DURATIONS_FOR_USUAL = 3;

/**
 * Words that mark a video as another version of the song. Each costs
 * `versionTerm` — unless the song's own name has it ("Wonderwall (Live)").
 */
export const VERSION_TERMS = [
  "live",
  "cover",
  "remix",
  "sped up",
  "slowed",
  "karaoke",
  "acoustic",
  // a-ha's "Take On Me (MTV Unplugged / Edit)" ranked third without it.
  "unplugged",
  "demo",
  "instrumental",
  "8d",
  "reaction",
  "tutorial",
  "lesson",
  "nightcore",
] as const;

const OFFICIAL_AUDIO = /\bofficial\s+audio\b/;
const OFFICIAL_VIDEO = /\bofficial\s+(?:music\s+|hd\s+|4k\s+)?video\b/;
const TOPIC_CHANNEL = / - topic$/;
const VEVO = /vevo$/;

/**
 * One non-zero term of a candidate's score, as data: what a caller labels a
 * candidate by ("Same title", "Live") without parsing `reasons`.
 */
export type RankTerm = { value: number } & (
  | { kind: "title" | "artist" | "extra-words" | "views"; share: number }
  | {
      kind:
        | "art-track"
        | "official-audio"
        | "official-video"
        | "artist-channel"
        | "human-synced";
    }
  /**
   * Its length is more than `DURATION_TOLERANCE` off `usualSec`: the song's
   * own length (`reference: "song"`, the query's `durationSec`) or, unknown,
   * the song's length as the best matches tell it (`"matches"`, `songDuration`).
   */
  | {
      kind: "duration-outlier";
      usualSec: number;
      reference: LengthReference;
      longer: boolean;
    }
  /** One of `VERSION_TERMS` the song's own name lacks. */
  | { kind: "version"; term: (typeof VERSION_TERMS)[number] }
  | { kind: "position"; rank: number }
);

/** Where a length is judged from: the song's own, or the best matches'. */
export type LengthReference = "song" | "matches";

/** A term in words, for logs: `title 1.00`, `art track`, `live`. */
export function rankTermReason(t: RankTerm): string {
  switch (t.kind) {
    case "title":
    case "artist":
    case "views":
      return `${t.kind} ${fmt(t.share)}`;
    case "extra-words":
      return `extra words ${fmt(t.share)}`;
    case "art-track":
      return "art track";
    case "official-audio":
      return "official audio";
    case "official-video":
      return "official video";
    case "artist-channel":
      return "artist's channel";
    case "duration-outlier":
      return "duration outlier";
    case "human-synced":
      return "human-synced";
    case "version":
      return t.term;
    case "position":
      return `position ${t.rank}`;
  }
}

/** A candidate with its score and what made it, best first. */
export interface RankedCandidate extends VideoCandidate {
  /** The sum of the terms below; only the order it gives means anything. */
  match: number;
  /** Each non-zero term of `match`, in the order scored. */
  terms: RankTerm[];
  /** `terms` in words, e.g. `["title 1.00", "art track", "live"]`. */
  reasons: string[];
}

function hasTerm(foldedText: string, term: string): boolean {
  return new RegExp(
    `(?:^|[^\\p{L}\\p{N}])${term.replace(/ /g, "\\s+")}(?:$|[^\\p{L}\\p{N}])`,
    "u",
  ).test(foldedText);
}

function share(wanted: readonly string[], have: ReadonlySet<string>): number {
  if (wanted.length === 0) return 0;
  return wanted.filter((t) => have.has(t)).length / wanted.length;
}

const compact = (key: string) => key.replace(/ /g, "");

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const within = (d: number, ref: number) =>
  Math.abs(d - ref) / ref <= DURATION_TOLERANCE;

/** A candidate's length beside its score on everything but its length. */
export interface ScoredDuration {
  durationSec: number;
  match: number;
}

/**
 * The song's length, as the best matches tell it: among the groups of two or
 * more lengths within `DURATION_TOLERANCE` of one candidate's, the one holding
 * the best-scored candidate (scored on everything but length), its median.
 * Not the median of all lengths, nor the commonest one: a search for an
 * artist with many hour-long mixes and loops has more of those than takes of
 * the song, and the song's own art track would read as the odd one out. One
 * take alone is not corroborated: `null` with fewer than three lengths, or no
 * group of two.
 */
export function songDuration(scored: readonly ScoredDuration[]): number | null {
  if (scored.length < MIN_DURATIONS_FOR_USUAL) return null;
  let best: { lengths: number[]; top: number } | null = null;
  for (const ref of scored) {
    const group = scored.filter((s) => within(s.durationSec, ref.durationSec));
    if (group.length < 2) continue;
    const top = Math.max(...group.map((s) => s.match));
    if (
      best === null ||
      top > best.top ||
      (top === best.top && group.length > best.lengths.length)
    ) {
      best = { lengths: group.map((s) => s.durationSec), top };
    }
  }
  return best === null ? null : median(best.lengths);
}

const fmt = (n: number) => n.toFixed(2);

function scoreCandidate(
  query: SongQuery,
  c: VideoCandidate,
  usual: { sec: number; reference: LengthReference } | null,
): { match: number; terms: RankTerm[] } {
  const terms: RankTerm[] = [];
  let match = 0;
  // Distributive over the term union: each kind keeps its own fields.
  type TermShape = RankTerm extends infer T
    ? T extends RankTerm
      ? Omit<T, "value">
      : never
    : never;
  const add = (value: number, term: TermShape) => {
    if (value === 0) return;
    match += value;
    terms.push({ ...term, value } as RankTerm);
  };

  const artistKey = normalizeSongKey(query.artist);
  const titleKey = normalizeSongKey(query.title);
  const artistWords = keyTokens(artistKey);
  const titleWords = keyTokens(titleKey);

  const rawTitle = foldText(c.title ?? "");
  const rawChannel = foldText(c.channel ?? "").trim();
  const channelName = rawChannel.replace(TOPIC_CHANNEL, "").replace(VEVO, "");
  const videoTitleWords = keyTokens(normalizeSongKey(c.title ?? ""));
  const channelKey = normalizeSongKey(channelName);
  const have = new Set([...videoTitleWords, ...keyTokens(channelKey)]);

  // ── Does it name the song? ──
  const titleShare = share(titleWords, have);
  add(RANK_WEIGHTS.titleMatch * titleShare, {
    kind: "title",
    share: titleShare,
  });
  // "OasisVEVO", "rickastleyVEVO": the artist written as one word.
  const channelIsArtist =
    artistKey !== "" && compact(channelKey) === compact(artistKey);
  const artistShare =
    channelIsArtist ||
    (artistKey !== "" &&
      compact(normalizeSongKey(c.title ?? "")).includes(compact(artistKey)))
      ? 1
      : share(artistWords, have);
  add(RANK_WEIGHTS.artistMatch * artistShare, {
    kind: "artist",
    share: artistShare,
  });
  if (videoTitleWords.length > 0) {
    const known = new Set([...titleWords, ...artistWords]);
    const extra =
      videoTitleWords.filter((t) => !known.has(t)).length /
      videoTitleWords.length;
    add(-RANK_WEIGHTS.extraWords * extra, {
      kind: "extra-words",
      share: extra,
    });
  }

  // ── What kind of upload? ──
  if (c.artTrack || TOPIC_CHANNEL.test(rawChannel)) {
    add(RANK_WEIGHTS.artTrack, { kind: "art-track" });
  } else if (OFFICIAL_AUDIO.test(rawTitle)) {
    add(RANK_WEIGHTS.officialAudio, { kind: "official-audio" });
  } else if (OFFICIAL_VIDEO.test(rawTitle)) {
    add(RANK_WEIGHTS.officialVideo, { kind: "official-video" });
  }
  if (channelIsArtist && (c.channelVerified || VEVO.test(rawChannel))) {
    add(RANK_WEIGHTS.artistChannel, { kind: "artist-channel" });
  }

  // ── Another version of the song? ──
  const songName = foldText(query.title);
  for (const term of VERSION_TERMS) {
    if (hasTerm(rawTitle, term) && !hasTerm(songName, term)) {
      add(-RANK_WEIGHTS.versionTerm, { kind: "version", term });
    }
  }
  if (
    usual !== null &&
    c.durationSec !== null &&
    !within(c.durationSec, usual.sec)
  ) {
    add(-RANK_WEIGHTS.durationOutlier, {
      kind: "duration-outlier",
      usualSec: usual.sec,
      reference: usual.reference,
      longer: c.durationSec > usual.sec,
    });
  }

  // ── What the sources say ──
  if (c.sources.some((s) => s.evidence === "human-synced")) {
    add(RANK_WEIGHTS.humanSynced, { kind: "human-synced" });
  }
  if (c.viewCount !== null && c.viewCount > 0) {
    const views = Math.min(1, Math.log10(c.viewCount) / 9);
    add(RANK_WEIGHTS.views * views, { kind: "views", share: views });
  }
  const bestRank = Math.min(...c.sources.map((s) => s.rank));
  add(-RANK_WEIGHTS.sourceRank * bestRank, {
    kind: "position",
    rank: bestRank,
  });

  return { match, terms };
}

/** The length the candidates are judged against: the song's own, else the best matches'. */
function songLength(
  query: SongQuery,
  candidates: readonly VideoCandidate[],
  unjudged: readonly { match: number }[],
): { sec: number; reference: LengthReference } | null {
  if (query.durationSec !== undefined) {
    return { sec: query.durationSec, reference: "song" };
  }
  const sec = songDuration(
    candidates.flatMap((c, i) =>
      c.durationSec !== null && c.durationSec > 0
        ? [{ durationSec: c.durationSec, match: unjudged[i]!.match }]
        : [],
    ),
  );
  return sec === null ? null : { sec, reference: "matches" };
}

/**
 * The candidates in the order they should be tried: best first. Pure; a tie
 * keeps the given order.
 *
 * - **Kind**: art track ("<Artist> - Topic") > "Official Audio" > "Official
 *   (Music) Video" > other uploads; an upload by the artist's own channel is
 *   a little better.
 * - **Version**: each of `VERSION_TERMS` in the title costs, unless the song's
 *   own name has it.
 * - **Match**: the token-set share of the song title and of the artist found
 *   in the video's title and channel, less the title's extra words.
 * - **Duration**: more than 25 % off the song's length costs — its own
 *   (`query.durationSec`) when known, else as the best matches tell it
 *   (`songDuration`).
 * - **Evidence**: a human-synced video (a Hooktheory transcription) gets a
 *   strong bonus.
 */
export function rankCandidates(
  query: SongQuery,
  candidates: readonly VideoCandidate[],
): RankedCandidate[] {
  const unjudged = candidates.map((c) => scoreCandidate(query, c, null));
  const usual = songLength(query, candidates, unjudged);
  return candidates
    .map((c, i) => ({
      c,
      i,
      ...(usual === null ? unjudged[i]! : scoreCandidate(query, c, usual)),
    }))
    .sort((a, b) => b.match - a.match || a.i - b.i)
    .map(({ c, match, terms }) => ({
      ...c,
      match,
      terms,
      reasons: terms.map(rankTermReason),
    }));
}
