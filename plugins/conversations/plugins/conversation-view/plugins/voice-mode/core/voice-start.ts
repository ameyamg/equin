/**
 * A conversation started by voice (Home's wave): what becomes of each turn
 * the user speaks before the conversation's own voice mode can hear them. A
 * pure reducer; the page-level host runs the ear, the launch and the
 * hand-over it asks for.
 *
 * - The **first** turn launches the task (its words are the first message).
 * - Turns heard while it launches, and until the conversation's ear takes
 *   over, are queued (`later`) — never launched, never dropped.
 * - The **hand-over** happens once the conversation exists, its ear is open
 *   (`ready`), and this ear is **quiet** (no turn being heard or held, and
 *   no voice for a pause — the engine's words trail the voice): the
 *   queued turns go to the conversation, in order, once; this ear closes.
 *   A turn in progress delays it until it ends, so no turn is cut in two
 *   between two microphones.
 * - Voice mode turned off for that conversation before the hand-over (End,
 *   the conversation left): the start ends there, its queued turns dropped
 *   with the rest of voice mode.
 */

export type VoiceStartState =
  /** No start: the ear is closed. */
  | { phase: "off" }
  /** Listening for the first turn. */
  | { phase: "hearing"; start: number; quiet: boolean }
  /** The first turn launches the task; later turns wait. */
  | {
      phase: "launching";
      start: number;
      words: string;
      later: readonly string[];
      quiet: boolean;
    }
  /** The conversation exists; waiting for its ear and for a quiet moment. */
  | {
      phase: "opened";
      conversationId: string;
      later: readonly string[];
      quiet: boolean;
      ready: boolean;
    }
  /** The launch failed: the words stay, to be typed instead. */
  | { phase: "failed"; words: string; message: string };

export type VoiceStartEvent =
  /** The wave was pressed: a start, its id unique in the page. */
  | { kind: "start"; start: number }
  /** The ear heard a whole turn. */
  | { kind: "turn"; words: string }
  /** The ear: quiet (no turn heard or held, no voice for a pause), or not. */
  | { kind: "ear"; quiet: boolean }
  /**
   * What the launch of start `start` came to. A launch answering after its
   * start ended (End pressed while it filed), or another start's, changes
   * nothing.
   */
  | { kind: "launched"; start: number; conversationId: string }
  /** The task was filed and not started (the run pill Off): nothing to hand over to. */
  | { kind: "not-started"; start: number }
  | { kind: "launch-failed"; start: number; message: string }
  /** The conversation's own ear is open (and ignoring what it hears). */
  | { kind: "ready"; conversationId: string }
  /** Voice mode went off for that conversation before the hand-over. */
  | { kind: "lost"; conversationId: string }
  /** End, Type instead, or Home left before the launch. */
  | { kind: "cancel" };

export type VoiceStartAction =
  | { kind: "none" }
  | { kind: "launch"; start: number; words: string }
  /** Give the conversation these turns, then close this ear. */
  | { kind: "hand-over"; conversationId: string; turns: readonly string[] }
  /** Close this ear; `dropped`: queued turns that will never be sent. */
  | { kind: "close"; dropped: readonly string[] };

export const VOICE_START_OFF: VoiceStartState = { phase: "off" };

interface Step {
  state: VoiceStartState;
  action: VoiceStartAction;
}

const NONE: VoiceStartAction = { kind: "none" };

export function voiceStart(
  state: VoiceStartState,
  event: VoiceStartEvent,
): Step {
  switch (event.kind) {
    case "start":
      // One start at a time: a second press while one runs changes nothing.
      if (state.phase === "off" || state.phase === "failed")
        return {
          state: { phase: "hearing", start: event.start, quiet: true },
          action: NONE,
        };
      return { state, action: NONE };
    case "cancel":
      if (state.phase === "off") return { state, action: NONE };
      return {
        state: VOICE_START_OFF,
        action: {
          kind: "close",
          dropped:
            state.phase === "launching" || state.phase === "opened"
              ? state.later
              : [],
        },
      };
    case "turn": {
      const words = event.words.trim();
      if (!words) return { state, action: NONE };
      if (state.phase === "hearing")
        return {
          state: {
            phase: "launching",
            start: state.start,
            words,
            later: [],
            quiet: state.quiet,
          },
          action: { kind: "launch", start: state.start, words },
        };
      if (state.phase === "launching" || state.phase === "opened")
        return handOverIfDue({ ...state, later: [...state.later, words] });
      return { state, action: NONE };
    }
    case "ear":
      if (
        state.phase === "hearing" ||
        state.phase === "launching" ||
        state.phase === "opened"
      )
        return handOverIfDue({ ...state, quiet: event.quiet });
      return { state, action: NONE };
    case "launched":
      if (state.phase !== "launching" || state.start !== event.start)
        return { state, action: NONE };
      return {
        state: {
          phase: "opened",
          conversationId: event.conversationId,
          later: state.later,
          quiet: state.quiet,
          ready: false,
        },
        action: NONE,
      };
    case "not-started":
      if (state.phase !== "launching" || state.start !== event.start)
        return { state, action: NONE };
      return {
        state: VOICE_START_OFF,
        action: { kind: "close", dropped: state.later },
      };
    case "launch-failed":
      if (state.phase !== "launching" || state.start !== event.start)
        return { state, action: NONE };
      return {
        state: {
          phase: "failed",
          // What was said after the first turn is the same request, kept too.
          words: [state.words, ...state.later].join(" "),
          message: event.message,
        },
        action: { kind: "close", dropped: [] },
      };
    case "ready":
      if (
        state.phase !== "opened" ||
        state.conversationId !== event.conversationId
      )
        return { state, action: NONE };
      return handOverIfDue({ ...state, ready: true });
    case "lost":
      if (
        state.phase !== "opened" ||
        state.conversationId !== event.conversationId
      )
        return { state, action: NONE };
      return {
        state: VOICE_START_OFF,
        action: { kind: "close", dropped: state.later },
      };
  }
}

function handOverIfDue(state: VoiceStartState): Step {
  if (state.phase === "opened" && state.ready && state.quiet)
    return {
      state: VOICE_START_OFF,
      action: {
        kind: "hand-over",
        conversationId: state.conversationId,
        turns: state.later,
      },
    };
  return { state, action: NONE };
}
