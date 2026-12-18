/**
 * When a spoken turn is over — the client's decision, never the agent's (an
 * agent turn costs seconds). A pure reducer over what the microphone's
 * session hears; the caller runs the timers, the `judge` and the `settle`.
 *
 * The standard of voice agents (Pipecat's Smart Turn, LiveKit's turn
 * detector, OpenAI's semantic VAD): a short pause asks a model whether the
 * speaker sounds finished, and only an unfinished answer waits — up to a
 * bound — so a finished sentence goes at once and a hesitation keeps the
 * floor (`research/2026-12-18-conversations-voice-mode-turn-end.md`).
 *
 * - Words come as `partial` (the engine's draft, replaced by the next) and
 *   `final` (appended, never revised). They trail the voice by a second or
 *   two, so only the VOICE (`voice`, the caller's voice gate) says the user
 *   went on talking.
 * - A **pause** ({@link TURN_CHECK_PAUSE_MS} with no voice) asks the turn
 *   model to **judge** the turn's audio (`judging`).
 * - **Judged finished**: the engine is asked to **settle** — its draft (the
 *   last ~2 s) becomes final at once — and the settled turn is sent, unless
 *   its words end on a filler or an open word ("and so", "euh", "the":
 *   {@link UNFINISHED_ENDINGS}).
 * - **Judged unfinished**, or settled on an open ending: `unfinished` — the
 *   floor stays the user's; voice brings the turn back to `hearing`, and the
 *   next pause judges it again, whole.
 * - An unfinished turn with no voice for {@link UNFINISHED_PAUSE_MS} is
 *   settled and sent as it is: a turn that trailed off, not one still coming.
 *   That is the bound on any wait this adds: a turn is never held longer
 *   than {@link UNFINISHED_PAUSE_MS} after the voice was last heard, plus the
 *   settle.
 */

/** No voice for this long asks the turn model whether the turn is over. */
export const TURN_CHECK_PAUSE_MS = 300;

/**
 * An unfinished turn (judged so, or ending on a filler) with no voice for
 * this long is sent as it is. Pipecat's fallback for an unfinished verdict
 * is the same 3 s.
 */
export const UNFINISHED_PAUSE_MS = 3_000;

/**
 * Voice heard within this long means the user may still be talking: the
 * engine's words trail the voice, so a quiet ear is one with no voice for a
 * while (the Home start's hand-over waits for it).
 */
export const QUIET_EAR_MS = 800;

/** A turn whose judged chance of being finished is at least this is sent. */
export const FINISHED_THRESHOLD = 0.5;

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
    "my",
    "your",
    "to",
    "of",
    "for",
    "with",
    "about",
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
    "du",
    "un",
    "une",
    "que",
    "pour",
    "avec",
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
 * `text` ends on a filler, a word no turn ends on, or a comma: the speaker is
 * not done. A question mark ends a turn whatever its last word ("do you
 * know?").
 */
export function endsUnfinished(text: string): boolean {
  const end = text.trimEnd();
  if (end.endsWith("?")) return false;
  if (end.endsWith(",")) return true;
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
 * - `hearing` — the user is talking; a pause will judge the turn.
 * - `judging` — the turn model was asked; its `judged` decides.
 * - `settling` — judged finished (or waited out): a settle was asked; its
 *   `settled` sends the turn.
 * - `unfinished` — it sounds unfinished (the model said so, or its words end
 *   on a filler): listening on, sent after {@link UNFINISHED_PAUSE_MS} with
 *   no voice.
 */
export type ListenPhase =
  "quiet" | "hearing" | "judging" | "settling" | "unfinished";

export interface ListenState {
  phase: ListenPhase;
  /** The turn's settled words so far. */
  finals: string;
  /** The engine's current draft, after `finals`. */
  partial: string;
  /**
   * While `settling`: the turn goes whatever its words (the wait is over).
   * While `unfinished`: why — the model's verdict on the audio, or the words.
   */
  forced: boolean;
  /** While `unfinished`: what said so. */
  why: "audio" | "words" | null;
  /** While `settling`: the user's voice came back — the turn is not over. */
  resumed: boolean;
}

export type ListenEvent =
  | { kind: "partial"; text: string }
  | { kind: "final"; text: string }
  /** The caller's voice gate heard voice (sent only while judging, settling or unfinished). */
  | { kind: "voice" }
  /** The caller's timer: {@link TURN_CHECK_PAUSE_MS} without voice, while `hearing`. */
  | { kind: "pause" }
  /** The turn model's verdict: the chance (0–1) the turn is finished. */
  | { kind: "judged"; complete: number }
  /** The engine answered the settle: every word heard before it is final. */
  | { kind: "settled" }
  /** The caller's timer: {@link UNFINISHED_PAUSE_MS} without voice, while `unfinished`. */
  | { kind: "unfinished-pause" }
  /**
   * The user cut in over the agent's voice (`barge-in.ts`): what they said so
   * far starts the turn, which ends at the next pause as any turn.
   */
  | { kind: "cut-in"; finals: string; partial: string };

export type ListenAction =
  | { kind: "none" }
  /** Ask the turn model whether the turn's audio sounds finished. */
  | { kind: "judge" }
  /** Ask the engine to settle (`useSpeechSession().settle()`). */
  | { kind: "settle" }
  /** The turn is over: send these words. */
  | { kind: "send"; text: string };

export const QUIET: ListenState = {
  phase: "quiet",
  finals: "",
  partial: "",
  forced: false,
  why: null,
  resumed: false,
};

/** What is heard of the turn so far: its settled words, then the draft. */
export function heardText(state: ListenState): string {
  return join(state.finals, state.partial);
}

function join(a: string, b: string): string {
  const left = a.trim();
  const right = b.trim();
  return left && right ? `${left} ${right}` : left || right;
}

/**
 * Whether the engine heard words: a letter or a digit. Its draft over
 * silence is often punctuation alone (the "." a settle leaves behind):
 * that starts no turn — it did, and every settle's "." asked the next one.
 */
function hasWords(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

/** Whether `listen` needs the caller's `voice` events in this phase. */
export function wantsVoice(phase: ListenPhase): boolean {
  return phase === "judging" || phase === "settling" || phase === "unfinished";
}

/** One step of the end-of-turn decision. */
export function listen(
  state: ListenState,
  event: ListenEvent,
): { state: ListenState; action: ListenAction } {
  const none = { kind: "none" } as const;
  const hearing = (s: ListenState): ListenState => ({
    ...s,
    phase: "hearing",
    forced: false,
    why: null,
    resumed: false,
  });
  switch (event.kind) {
    case "partial": {
      const next = { ...state, partial: event.text };
      return {
        state:
          hasWords(event.text) && state.phase === "quiet"
            ? hearing(next)
            : next,
        action: none,
      };
    }
    case "final": {
      // Punctuation settled between turns ends the silence, not a turn:
      // kept, it led the next one (". Add a task…").
      if (state.phase === "quiet" && !hasWords(event.text))
        return { state: { ...state, partial: "" }, action: none };
      const next = {
        ...state,
        finals: join(state.finals, event.text),
        partial: "",
      };
      return {
        state:
          hasWords(event.text) && state.phase === "quiet"
            ? hearing(next)
            : next,
        action: none,
      };
    }
    case "voice":
      // They went on: a verdict or a settle asked before is out of date.
      if (state.phase === "judging" || state.phase === "unfinished")
        return { state: hearing(state), action: none };
      if (state.phase === "settling" && !state.resumed)
        return { state: { ...state, resumed: true }, action: none };
      return { state, action: none };
    case "pause":
      if (state.phase !== "hearing") return { state, action: none };
      return {
        state: { ...state, phase: "judging" },
        action: { kind: "judge" },
      };
    case "judged":
      if (state.phase !== "judging") return { state, action: none };
      if (event.complete >= FINISHED_THRESHOLD)
        return {
          state: { ...state, phase: "settling", forced: false, resumed: false },
          action: { kind: "settle" },
        };
      return {
        state: { ...state, phase: "unfinished", why: "audio" },
        action: none,
      };
    case "unfinished-pause":
      if (state.phase !== "unfinished") return { state, action: none };
      return {
        state: { ...state, phase: "settling", forced: true, resumed: false },
        action: { kind: "settle" },
      };
    case "cut-in":
      return {
        state: hearing({
          ...state,
          finals: join(state.finals, event.finals),
          // The engine's draft goes on: its next partial replaces this one.
          partial: event.partial,
        }),
        action: none,
      };
    case "settled": {
      if (state.phase !== "settling") return { state, action: none };
      // Voice, or words, after the settle: they went on talking.
      if (state.resumed || hasWords(state.partial))
        return { state: hearing(state), action: none };
      const text = state.finals.trim();
      if (!hasWords(text)) return { state: QUIET, action: none };
      if (!state.forced && endsUnfinished(text))
        return {
          state: { ...state, phase: "unfinished", finals: text, why: "words" },
          action: none,
        };
      return { state: QUIET, action: { kind: "send", text } };
    }
  }
}
