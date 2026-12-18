/**
 * Talking over the agent: what the microphone's engine hears WHILE the
 * agent's voice plays, and whether it is the user cutting in. A pure reducer;
 * the caller ducks and stops the voice, and hands what was said to the turn
 * reducer (`turn-end.ts`).
 *
 * The microphone stays open while the voice plays. The browser's echo
 * cancellation is the first line: measured on this machine's laptop speakers
 * (2026-12-18, `research/2026-12-18-conversations-voice-mode-interruptions.md`),
 * it took the voice from −27 dBFS to the room's floor and Parakeet transcribed
 * none of it, while a voice from outside the page came through whole. Its
 * residue is not quiet in the first seconds of a capture, so the level cannot
 * tell the two apart: the WORDS do. What was heard is:
 *
 * - `echo` — mostly runs of what the voice is saying: its word PAIRS, in
 *   order ({@link ECHO_SHARE}; one word alone: a word of it). A user reusing
 *   a word of the reply ("no, the build") is not echo. `No flaw:` acoustic
 *   echo is outside our control; this is the bound around the canceller.
 * - `noise` — no voice under it (`voiced` false), or a phrase the engine makes
 *   up in near-silence ({@link IMAGINED}).
 * - `backchannel` — only "mm-hmm", "yeah", "right"… ({@link BACKCHANNELS}):
 *   listening, not taking the floor.
 * - `stop` — exactly a stop phrase ({@link STOP_PHRASES}).
 * - `speech` — two words or more, none of the above: the user cuts in.
 * - `unsure` — one word that is none of the above: the next decides.
 *
 * `stop` and `speech` cut in. A FINAL classed echo, noise or backchannel is
 * dropped: the next words are judged alone. Heard as one stretch, the
 * voice's echo then the user's words: the echo run is left out and the rest
 * judged alone (`judgeOverlap`). Echo pairs are counted across the voice's
 * sentences, since its echo runs from one into the next.
 */

/**
 * Words that say "I'm listening, go on", per language — every list checked
 * (the engine names no language). A cut-in made only of these is not one.
 */
export const BACKCHANNELS: Readonly<Record<string, readonly string[]>> = {
  en: [
    "mm",
    "mmm",
    "mhm",
    "mm-hmm",
    "mm-hm",
    "hmm",
    "hm",
    "uh-huh",
    "uh",
    "um",
    "ah",
    "oh",
    "yeah",
    "yes",
    "yep",
    "yup",
    "right",
    "okay",
    "ok",
    "sure",
    "cool",
    "nice",
    "i",
    "see",
    "got",
    "it",
  ],
  fr: [
    "oui",
    "ouais",
    "d'accord",
    "ok",
    "ah",
    "euh",
    "hum",
    "voilà",
    "ouai",
    "bon",
  ],
};

/**
 * Phrases the speech engine makes up from near-silence (seen in stage 4's
 * logs; its "Mm-hmm." is a backchannel already): never a cut-in, whatever
 * level is under them.
 */
export const IMAGINED: readonly string[] = [
  "thank you",
  "thanks",
  "thank you very much",
  "you",
  "bye",
];

/**
 * What stops the agent's turn when said alone: the voice stops, and the
 * agent's running turn is stopped as by Stop (`isStopCommand`). Anything else
 * said is a turn, so a side remark never kills a long build.
 */
export const STOP_PHRASES: Readonly<Record<string, readonly string[]>> = {
  en: [
    "stop",
    "stop it",
    "stop stop",
    "please stop",
    "stop please",
    "stop now",
    "stop there",
  ],
  fr: ["arrête", "arrête-toi", "stop arrête", "arrête stop"],
};

/** At or above this share of word pairs found in what is being said: echo. */
export const ECHO_SHARE = 0.6;

/** The words of `text`, lowercased, punctuation dropped (apostrophes and hyphens kept). */
export function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/[^\p{L}\p{N}'\s-]+/gu, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^[-']+|[-']+$/g, ""))
    .filter(Boolean);
}

const BACKCHANNEL_WORDS = new Set(
  Object.values(BACKCHANNELS).flat().flatMap(wordsOf),
);

/**
 * A hum, however the engine spells it — measured: "MMH", "M M huh", "MM Hum",
 * "mhm", "hmm". Its letters vary with the voice; its shape does not.
 */
const HUM = /^(?:m+h*m*|h+m+|m+-?h+m+|u+h+|hu+h|hu+m+|uh-huh)$/;

function isBackchannelWord(word: string): boolean {
  return BACKCHANNEL_WORDS.has(word) || HUM.test(word);
}
const IMAGINED_PHRASES = new Set(IMAGINED.map((p) => wordsOf(p).join(" ")));
const STOPS = new Set(
  Object.values(STOP_PHRASES)
    .flat()
    .map((p) => wordsOf(p).join(" ")),
);

/** `text` is exactly a stop phrase ("Stop.", "stop it"). */
export function isStopCommand(text: string): boolean {
  return STOPS.has(wordsOf(text).join(" "));
}

export type BargeClass =
  "echo" | "noise" | "backchannel" | "stop" | "speech" | "unsure" | "nothing";

/**
 * What `heard` is, while `spoken` is being said (the sentence playing and the
 * ones just before it: the echo arrives late).
 */
export function classifyOverlap(
  heard: string,
  ctx: { spoken: readonly string[]; voiced: boolean },
): BargeClass {
  return judgeOverlap(heard, ctx).as;
}

/**
 * {@link classifyOverlap}, with the user's own words: when the engine heard
 * the voice's echo and then the user in one stretch ("Sure, I looked at the
 * build. Stop."), the echo run it starts with is not theirs — it is left out,
 * and the rest is judged alone. `text` is what is left (all of `heard` when
 * nothing was left out).
 */
export function judgeOverlap(
  heard: string,
  ctx: { spoken: readonly string[]; voiced: boolean },
): { as: BargeClass; text: string } {
  const words = wordsOf(heard);
  if (words.length === 0) return { as: "nothing", text: heard };
  if (!ctx.voiced || IMAGINED_PHRASES.has(words.join(" ")))
    return { as: "noise", text: heard };
  // Before echo: a missed "stop" costs more than the voice stopping on its
  // own word (which the canceller removes, and a draft rarely holds alone).
  if (STOPS.has(words.join(" "))) return { as: "stop", text: heard };
  const known = knownPairs(ctx.spoken);
  const echoed = echoPrefix(words, known);
  // Every word a run of the voice's own: echo, whatever words it holds
  // (its backchannel-looking words — "I", "it", "right" — included).
  if (echoed === words.length) return { as: "echo", text: heard };
  const rest = words.slice(echoed);
  // The voice's words, then the user's: judge the user's alone. One word
  // after an echo run is judged with it unless it is a stop (a misheard last
  // word of the echo is not the user).
  if (echoed > 0 && (rest.length >= 2 || STOPS.has(rest.join(" ")))) {
    const text = dropWords(heard, echoed);
    return { as: judgeOwn(rest, ctx.spoken, known), text };
  }
  return { as: judgeOwn(words, ctx.spoken, known), text: heard };
}

function judgeOwn(
  words: readonly string[],
  spoken: readonly string[],
  known: ReadonlySet<string>,
): BargeClass {
  if (STOPS.has(words.join(" "))) return "stop";
  // The voice's own words, judged whole first: setting its backchannel-
  // looking words aside ("I think it should work") would break its pairs.
  if (words.length >= 2 && isEcho(words, spoken, known)) return "echo";
  // The backchannels set aside, what is left is judged: a hum inside the
  // voice's echo ("build. Mm-hmm. It failed") is still the echo and a hum;
  // "okay, stop" is still a stop.
  const core = words.filter((w) => !isBackchannelWord(w));
  if (core.length === 0) return "backchannel";
  if (core.length < words.length && STOPS.has(core.join(" "))) return "stop";
  if (isEcho(core, spoken, known)) return "echo";
  return core.length >= 2 ? "speech" : "unsure";
}

function pairsOf(words: readonly string[]): string[] {
  return words.slice(1).map((w, i) => `${words[i]} ${w}`);
}

/**
 * The word pairs of what is being said, across its sentences too: the echo
 * of a sentence's end runs into the next one's start ("one line. Should I").
 */
function knownPairs(spoken: readonly string[]): Set<string> {
  return new Set(pairsOf(spoken.flatMap(wordsOf)));
}

/** How many of `words`' first words are a run of the voice's own (two or more). */
function echoPrefix(
  words: readonly string[],
  known: ReadonlySet<string>,
): number {
  let n = 1;
  while (n < words.length && known.has(`${words[n - 1]} ${words[n]}`)) n += 1;
  return n >= 2 ? n : 0;
}

/** `text` without the tokens holding its first `count` words. */
function dropWords(text: string, count: number): string {
  const tokens = text.trim().split(/\s+/);
  let seen = 0;
  let i = 0;
  while (i < tokens.length && seen < count) {
    seen += wordsOf(tokens[i]!).length;
    i += 1;
  }
  return tokens.slice(i).join(" ");
}

function isEcho(
  words: readonly string[],
  spoken: readonly string[],
  known: ReadonlySet<string>,
): boolean {
  if (words.length === 1)
    return spoken.some((s) => wordsOf(s).includes(words[0]!));
  const pairs = pairsOf(words);
  return pairs.filter((p) => known.has(p)).length / pairs.length >= ECHO_SHARE;
}

/**
 * The voice's echo run `text` starts with, left out — `text` itself when it
 * starts with none, or is nothing else. For the engine's later drafts of a
 * stretch already cut in on: each draft is decoded from the stretch's start,
 * so the echo left out of the cut comes back in it.
 */
export function withoutEchoPrefix(
  text: string,
  spoken: readonly string[],
): string {
  const words = wordsOf(text);
  const echoed = echoPrefix(words, knownPairs(spoken));
  return echoed > 0 && echoed < words.length ? dropWords(text, echoed) : text;
}

/**
 * An unsure word over the voice (one word, none of the kinds) is let go after
 * this long with no voice: it was not the start of a cut-in, and the voice it
 * ducked comes back up. Longer than the engine's draft trails the voice, so a
 * second word still being decoded is not lost.
 */
export const UNSURE_EXPIRES_MS = 2500;

/** What was heard over the voice and not judged away yet. */
export interface BargeState {
  /** Finals kept (unsure ones), in order. */
  finals: string;
  /** The engine's draft after them. */
  partial: string;
}

export const NO_BARGE: BargeState = { finals: "", partial: "" };

export type BargeEvent =
  { kind: "partial"; text: string } | { kind: "final"; text: string };

export type BargeAction =
  | { kind: "none" }
  /** Words that may be the user's: turn the voice down while the next decide. */
  | { kind: "duck" }
  /** Nothing pending is the user's: the voice back up. */
  | { kind: "unduck" }
  /**
   * The user cuts in: stop the voice; what they said (its settled `finals`
   * and the engine's `partial` draft, which goes on) starts their turn.
   */
  | {
      kind: "cut";
      text: string;
      finals: string;
      partial: string;
      stop: boolean;
    }
  /** A final judged away: dropped, never part of a turn. */
  | { kind: "drop"; text: string; as: BargeClass };

function join(a: string, b: string): string {
  const left = a.trim();
  const right = b.trim();
  return left && right ? `${left} ${right}` : left || right;
}

/** What is heard over the voice so far: kept finals, then the draft. */
export function bargeText(state: BargeState): string {
  return join(state.finals, state.partial);
}

/**
 * One step: the words heard over the voice, judged. `voiced`: a captured
 * frame carried voice since the voice began (the session's `onVoice`).
 * `audible`: a sentence is playing now — not the gap while the reply streams
 * before its next sentence, where a "yes" is not said over anything: it is
 * kept, never dropped as a backchannel, and starts the turn when the voice
 * is over.
 */
export function bargeIn(
  state: BargeState,
  event: BargeEvent,
  ctx: { spoken: readonly string[]; voiced: boolean; audible: boolean },
): { state: BargeState; action: BargeAction } {
  const next: BargeState =
    event.kind === "partial"
      ? { ...state, partial: event.text }
      : { finals: join(state.finals, event.text), partial: "" };
  const text = bargeText(next);
  const { as: judged, text: own } = judgeOverlap(text, ctx);
  // Said in the gap before the next sentence: kept, it may be an answer.
  if (judged === "backchannel" && !ctx.audible)
    return { state: next, action: { kind: "none" } };
  switch (judged) {
    case "stop":
    case "speech": {
      // The echo run it started with left out, from the finals first.
      const left =
        own === text ? null : wordsOf(text).length - wordsOf(own).length;
      const finalWords = wordsOf(next.finals).length;
      const finals =
        left === null
          ? next.finals
          : dropWords(next.finals, Math.min(left, finalWords));
      const partial =
        left === null || left <= finalWords
          ? next.partial
          : dropWords(next.partial, left - finalWords);
      return {
        state: NO_BARGE,
        action: {
          kind: "cut",
          text: own,
          finals,
          partial,
          stop: judged === "stop",
        },
      };
    }
    case "unsure":
      return { state: next, action: { kind: "duck" } };
    case "nothing":
      return { state: next, action: { kind: "unduck" } };
    case "backchannel":
    case "echo":
    case "noise":
      // Only a final settles it: a draft may still grow into a cut-in.
      if (event.kind === "final")
        return {
          state: NO_BARGE,
          action: { kind: "drop", text, as: judged },
        };
      return {
        state: next,
        action:
          judged === "backchannel" ? { kind: "duck" } : { kind: "unduck" },
      };
  }
}
