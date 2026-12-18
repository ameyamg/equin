/**
 * When a spoken turn is over — the client's decision, never the agent's (an
 * agent turn costs seconds). A pure reducer over what the microphone's
 * session hears; the caller runs the pause timer and the `settle`.
 *
 * - Words come as `partial` (the engine's draft, replaced by the next) and
 *   `final` (appended, never revised).
 * - A **pause** ({@link END_OF_TURN_PAUSE_MS} with no new words) asks the
 *   engine to **settle**: its draft (the last ~2 s) becomes final at once.
 * - **Settled**: the turn is everything final. It is sent, unless it ends on a
 *   filler ("uh", "and so", "euh", "et du coup": {@link UNFINISHED_ENDINGS})
 *   — then the user has not finished: it is **held**, and listening goes on;
 *   what they say next joins it and the next pause decides again.
 * - Words heard while settling mean they went on talking: the settle decides
 *   nothing, the next pause does.
 * - A **held** turn is sent anyway after {@link HELD_PAUSE_MS} with no voice:
 *   "and so…" then silence is a turn that trailed off, not one still coming.
 *   (Stage 4's held turn waited for the user's voice forever.)
 */

/** No new words for this long ends what is being said: the engine is asked to settle it. */
export const END_OF_TURN_PAUSE_MS = 800;

/** A held turn with no voice for this long is sent as it is. */
export const HELD_PAUSE_MS = 3_000;

/**
 * Endings that say the speaker has not finished: a filler, or a word that
 * cannot end a sentence (a conjunction, an article). Per language, as plain
 * data. The speech engine names no language (Parakeet returns text only), so
 * {@link endsUnfinished} checks every language's list: none of these ends a
 * finished turn in any of them.
 */
export const UNFINISHED_ENDINGS: Readonly<Record<string, readonly string[]>> = {
  en: [
    "uh",
    "um",
    "uhm",
    "er",
    "erm",
    "hmm",
    "mm",
    "and",
    "and so",
    "and then",
    "but",
    "or",
    "because",
    "you know",
    "i mean",
    "the",
    "an",
  ],
  fr: [
    "euh",
    "heu",
    "hum",
    "bah",
    "ben",
    "et",
    "et du coup",
    "du coup",
    "et puis",
    "et donc",
    "donc",
    "mais",
    "ou",
    "parce que",
    "alors",
    "le",
    "la",
    "les",
    "de",
    "des",
  ],
};

/** The words of `text`, lowercased, punctuation dropped (apostrophes kept). */
function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}'’\s-]+/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
}

const ENDINGS: readonly (readonly string[])[] = Object.values(
  UNFINISHED_ENDINGS,
)
  .flat()
  .map(words);

/**
 * `text` ends on a filler or a word no turn ends on: the speaker is not done.
 * A question mark ends a turn whatever its last word ("do you know?").
 */
export function endsUnfinished(text: string): boolean {
  if (text.trimEnd().endsWith("?")) return false;
  const said = words(text);
  return ENDINGS.some(
    (ending) =>
      ending.length > 0 &&
      ending.length <= said.length &&
      ending.every((w, i) => said[said.length - ending.length + i] === w),
  );
}

/**
 * - `quiet` — nothing heard since the last turn was sent.
 * - `hearing` — words are coming; a pause will settle them.
 * - `settling` — a settle was asked; its `settled` decides.
 * - `holding` — settled on an unfinished ending: kept, listening on.
 */
export type ListenPhase = "quiet" | "hearing" | "settling" | "holding";

export interface ListenState {
  phase: ListenPhase;
  /** The turn's settled words so far (a held turn's included). */
  finals: string;
  /** The engine's current draft, after `finals`. */
  partial: string;
}

export type ListenEvent =
  | { kind: "partial"; text: string }
  | { kind: "final"; text: string }
  /** The caller's timer: {@link END_OF_TURN_PAUSE_MS} without a new word, while `hearing`. */
  | { kind: "pause" }
  /** The engine answered the settle: every word heard before it is final. */
  | { kind: "settled" }
  /** The caller's timer: {@link HELD_PAUSE_MS} without voice, while `holding`. */
  | { kind: "held-pause" }
  /**
   * The user cut in over the agent's voice (`barge-in.ts`): what they said so
   * far starts the turn, which ends at the next pause as any turn.
   */
  | { kind: "cut-in"; finals: string; partial: string };

export type ListenAction =
  | { kind: "none" }
  /** Ask the engine to settle (`useSpeechSession().settle()`). */
  | { kind: "settle" }
  /** The turn is over: send these words. */
  | { kind: "send"; text: string }
  /** The turn ends unfinished: kept, not sent. */
  | { kind: "hold"; text: string };

export const QUIET: ListenState = { phase: "quiet", finals: "", partial: "" };

/** What is heard of the turn so far: its settled words, then the draft. */
export function heardText(state: ListenState): string {
  return join(state.finals, state.partial);
}

function join(a: string, b: string): string {
  const left = a.trim();
  const right = b.trim();
  return left && right ? `${left} ${right}` : left || right;
}

/** One step of the end-of-turn decision. */
export function listen(
  state: ListenState,
  event: ListenEvent,
): { state: ListenState; action: ListenAction } {
  const none = { kind: "none" } as const;
  switch (event.kind) {
    case "partial": {
      const next = { ...state, partial: event.text };
      // New words wake a quiet or held turn; while settling, the settle decides.
      if (
        event.text.trim() &&
        (state.phase === "quiet" || state.phase === "holding")
      )
        next.phase = "hearing";
      return { state: next, action: none };
    }
    case "final": {
      const next = {
        ...state,
        finals: join(state.finals, event.text),
        partial: "",
      };
      if (
        event.text.trim() &&
        (state.phase === "quiet" || state.phase === "holding")
      )
        next.phase = "hearing";
      return { state: next, action: none };
    }
    case "pause":
      if (state.phase !== "hearing") return { state, action: none };
      return {
        state: { ...state, phase: "settling" },
        action: { kind: "settle" },
      };
    case "held-pause":
      if (state.phase !== "holding") return { state, action: none };
      return { state: QUIET, action: { kind: "send", text: state.finals } };
    case "cut-in":
      return {
        state: {
          phase: "hearing",
          finals: join(state.finals, event.finals),
          // The engine's draft goes on: its next partial replaces this one.
          partial: event.partial,
        },
        action: none,
      };
    case "settled": {
      if (state.phase !== "settling") return { state, action: none };
      // Words after the settle: they went on talking.
      if (state.partial.trim())
        return { state: { ...state, phase: "hearing" }, action: none };
      const text = state.finals.trim();
      if (!text) return { state: QUIET, action: none };
      if (endsUnfinished(text))
        return {
          state: { phase: "holding", finals: text, partial: "" },
          action: { kind: "hold", text },
        };
      return { state: QUIET, action: { kind: "send", text } };
    }
  }
}
