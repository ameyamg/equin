import { useEffect, useRef, useState } from "react";
import { PARAKEET_ENGINE } from "@plugins/media/plugins/speech/core";
import {
  SpeechSettleAbandonedError,
  useSpeechSession,
  useSpeechSetup,
  type SpeechSessionState,
  type SpeechSetup,
} from "@plugins/media/plugins/speech/web";
import {
  useEventCallback,
  useLatestRef,
} from "@plugins/primitives/plugins/latest-ref/web";
import { clientLog } from "@plugins/primitives/plugins/log-channels/web";
import {
  END_OF_TURN_PAUSE_MS,
  HELD_PAUSE_MS,
  NO_BARGE,
  QUIET,
  UNSURE_EXPIRES_MS,
  bargeIn,
  bargeText,
  classifyOverlap,
  judgeOverlap,
  heardText,
  listen,
  withoutEchoPrefix,
  type BargeEvent,
  type BargeState,
  type ListenEvent,
  type ListenPhase,
  type ListenState,
} from "../../core";

/** The engine voice mode hears the user with. */
export const LISTEN_ENGINE = PARAKEET_ENGINE.id;

/** What the microphone side of voice mode is doing, for the surface. */
export interface VoiceListening {
  setup: SpeechSetup;
  install: () => void;
  session: SpeechSessionState;
  /** Where the user's turn is (`turn-end.ts`), and what was heard of it. */
  phase: ListenPhase;
  heard: string;
  /**
   * Voice was heard within the last `END_OF_TURN_PAUSE_MS` — the user may be
   * talking before the engine has any of their words (its draft trails the
   * voice by a second or two).
   */
  voiced: boolean;
  /** The user's mute: the microphone reaches the engine as silence. */
  muted: boolean;
  toggleMute: () => void;
  /** Open the microphone — inside a press. */
  begin: () => void;
}

/** The user talked over the agent's voice. */
export interface CutIn {
  /** What they said so far (the turn goes on until they pause). */
  text: string;
  /** It was only "stop". */
  stop: boolean;
  /** `performance.now()` of the first voiced frame under it. */
  voiceAt: number;
}

/** A spoken turn, ready to send. */
export interface HeardTurn {
  text: string;
  /** `performance.now()` when the voice was last heard (for the end of speech → sent timing). */
  voiceEndedAt: number;
}

/**
 * Voice mode's ear: while `on`, the microphone is open and each turn the user
 * speaks is handed to `onTurn` once it is over — a pause settles the engine's
 * draft so the ending is intact, and an unfinished ending (a filler) is held
 * until they go on or stay quiet for `HELD_PAUSE_MS` (`listen`, core). The
 * pause is the VOICE's: no captured frame carrying voice for
 * `END_OF_TURN_PAUSE_MS` (`onVoice`). The engine's draft trails the voice by
 * a second or two, so timing it on the text cut a turn in mid-sentence.
 *
 * The microphone stays open while the agent's voice plays (`voicing`): what
 * is heard then is judged by `bargeIn` (core) against what is being said
 * (`spoken()`): the agent's own voice coming back, a cough, an "mm-hmm" are
 * dropped; a first word ducks the voice (`onDuck`), and real words cut in —
 * `onCut` stops the voice, and they start the user's turn. Words still
 * pending when the voice ends on its own start the turn too, so an answer
 * said as the voice stops is not clipped.
 */
/** Voiced frames this far apart are two runs of voice, for the cut-in's timing. */
const VOICE_RUN_GAP_MS = 250;

/**
 * A turn whose voice began this long after the agent's voice stopped is the
 * user's alone: its words are never judged as echo (an answer repeating the
 * reply's words — "Run the tests." — is theirs). Room for the echo's own
 * tail through the canceller.
 */
const ECHO_TAIL_MS = 300;

export function useVoiceListening({
  on,
  deferred = false,
  voicing,
  audible,
  spoken,
  onTurn,
  onDropped,
  onCut,
  onDuck,
}: {
  on: boolean;
  /**
   * Another ear still hears the user for this conversation (a conversation
   * started by voice, `voice-start-store.ts`): the microphone opens — so it
   * is listening when the hand-over comes — but what it hears is ignored.
   * Once it turns false, everything heard before is settled and dropped
   * (the other ear has it), and listening starts for real.
   */
  deferred?: boolean;
  /** The agent's voice is playing (or about to: sentences wait, the reply streams). */
  voicing: boolean;
  /** A sentence is playing now (not the gap before the next one). */
  audible: boolean;
  /** What the voice is saying and just said: echo is judged against it. */
  spoken: () => readonly string[];
  onTurn: (turn: HeardTurn) => void;
  /** A turn was heard and dropped (no voice under it, or the voice's echo). */
  onDropped: () => void;
  /** The user talked over the voice: stop it. */
  onCut: (cut: CutIn) => void;
  /** Turn the voice down (words that may be the user's) or back up. */
  onDuck: (on: boolean) => void;
}): VoiceListening {
  const { setup, install } = useSpeechSetup(LISTEN_ENGINE);
  const [muted, setMuted] = useState(false);
  const [state, setState] = useState<ListenState>(QUIET);
  const stateRef = useRef<ListenState>(QUIET);
  const lastVoiceAtRef = useRef(0);
  // When the last turn ended (sent or dropped): a turn is the user's only if
  // voice was heard after it.
  const turnEndedAtRef = useRef(0);
  // The first voiced frame of the turn being heard, and when the agent's
  // voice last stopped (Infinity while it plays): echo is judged only in a
  // turn that began over the voice or just after it.
  const turnVoiceAtRef = useRef(0);
  const voiceStoppedAtRef = useRef(0);
  // After a cut: what the voice was saying, so the engine's later drafts of
  // the same stretch leave the echo run out again (until its final).
  const cutEchoRef = useRef<readonly string[] | null>(null);
  const onTurnRef = useLatestRef(onTurn);
  const onCutRef = useLatestRef(onCut);
  const onDuckRef = useLatestRef(onDuck);
  const spokenRef = useLatestRef(spoken);
  const voicingRef = useLatestRef(voicing);
  const audibleRef = useLatestRef(audible);
  const onDroppedRef = useLatestRef(onDropped);
  // Voice heard lately (`voiced`): set by a voiced frame, cleared by a
  // pause in the voice — one timer, due a pause after the last frame.
  const [voiced, setVoiced] = useState(false);
  const voicedRef = useRef(false);
  const armVoicedRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const arm = (): void => {
      const quietFor = performance.now() - lastVoiceAtRef.current;
      if (quietFor >= END_OF_TURN_PAUSE_MS) {
        timer = null;
        voicedRef.current = false;
        setVoiced(false);
      } else timer = setTimeout(arm, END_OF_TURN_PAUSE_MS - quietFor);
    };
    armVoicedRef.current = () => {
      if (timer === null) arm();
    };
    return () => {
      if (timer !== null) clearTimeout(timer);
      armVoicedRef.current = null;
    };
  }, []);
  // Deferred, or dropping what was heard before the hand-over: nothing heard
  // counts.
  const deferredRef = useLatestRef(deferred);
  const discardingRef = useRef(false);
  const deaf = (): boolean => deferredRef.current || discardingRef.current;
  // Words heard over the voice, not judged away yet, and since when (a
  // word is the user's only if voice was captured after that).
  const bargeRef = useRef<BargeState>(NO_BARGE);
  const bargeSinceRef = useRef(0);
  const firstVoiceRef = useRef<number | null>(null);

  // The settle of the session below, for `dispatch` (declared before it:
  // the session hands its finals to `dispatch`), and `dispatch` itself, for
  // the settle's answer.
  const settleRef = useRef<(() => Promise<void>) | null>(null);
  const dispatchRef = useRef<((event: ListenEvent) => void) | null>(null);

  const dispatch = useEventCallback((event: ListenEvent): void => {
    const before = stateRef.current;
    const step = listen(before, event);
    stateRef.current = step.state;
    setState(step.state);
    switch (step.action.kind) {
      case "settle": {
        const settle = settleRef.current;
        if (!settle) throw new Error("voice mode: no speech session to settle");
        settle().then(
          () => dispatchRef.current?.({ kind: "settled" }),
          (err: unknown) => {
            // The session ended before it settled: its own state says why.
            if (err instanceof SpeechSettleAbandonedError) return;
            throw err;
          },
        );
        break;
      }
      case "send": {
        const voiced = lastVoiceAtRef.current > turnEndedAtRef.current;
        turnEndedAtRef.current = performance.now();
        // Words with no voice under them: the engine made them up from the
        // room's near-silence ("Thank you.", "Mm-hmm."), never the user.
        if (!voiced) {
          clientLog(
            "voice-mode",
            `dropped words heard with no voice: ${step.action.text}`,
          );
          onDroppedRef.current();
          break;
        }
        // Begun well after the voice stopped: all the user's own words.
        const overVoiceTurn =
          turnVoiceAtRef.current <= voiceStoppedAtRef.current + ECHO_TAIL_MS;
        if (!overVoiceTurn) {
          onTurnRef.current({
            text: step.action.text,
            voiceEndedAt: lastVoiceAtRef.current,
          });
          break;
        }
        // The tail of the agent's own voice, settled after it stopped (the
        // engine's draft trails by a second or two) — alone, or before the
        // user's own words, which go on without it.
        const own = judgeOverlap(step.action.text, {
          spoken: spokenRef.current(),
          voiced,
        });
        if (own.as === "echo") {
          clientLog(
            "voice-mode",
            `dropped the voice's own words heard back: ${step.action.text}`,
          );
          onDroppedRef.current();
          break;
        }
        if (own.text !== step.action.text)
          clientLog(
            "voice-mode",
            `left the voice's own words out of the turn: ${step.action.text}`,
          );
        onTurnRef.current({
          text: own.text,
          voiceEndedAt: lastVoiceAtRef.current,
        });
        break;
      }
      case "hold":
      case "none":
        break;
    }
  });

  useEffect(() => {
    dispatchRef.current = dispatch;
  }, [dispatch]);

  /**
   * Whether the engine's words go to the barge-in judge: the voice plays and
   * the user does not hold the floor (a turn being said goes on as one).
   */
  const overVoice = useEventCallback(
    (): boolean =>
      voicingRef.current &&
      (stateRef.current.phase === "quiet" ||
        stateRef.current.phase === "holding"),
  );

  // The deadline of a word kept over the voice (see `armExpiry`).
  const expiryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // `armExpiry` itself, for its own timer (set below once declared).
  const armExpiryRef = useRef<(() => void) | null>(null);
  const resetBarge = useEventCallback((): void => {
    if (expiryRef.current !== null) clearTimeout(expiryRef.current);
    expiryRef.current = null;
    bargeRef.current = NO_BARGE;
    bargeSinceRef.current = performance.now();
    firstVoiceRef.current = null;
  });

  /**
   * A word kept over a playing voice (an unsure one), with no voice after it
   * for UNSURE_EXPIRES_MS: not the start of a cut-in — let go, the voice back
   * up. A deadline from the last voiced frame, moved on by voice since; none
   * while nothing is kept, or nothing plays (the gap's words start the turn).
   */
  const armExpiry = useEventCallback((): void => {
    if (expiryRef.current !== null) clearTimeout(expiryRef.current);
    expiryRef.current = null;
    if (!bargeText(bargeRef.current) || !audibleRef.current) return;
    const quietFor = performance.now() - lastVoiceAtRef.current;
    if (quietFor < UNSURE_EXPIRES_MS) {
      expiryRef.current = setTimeout(
        () => armExpiryRef.current?.(),
        Math.max(UNSURE_EXPIRES_MS - quietFor, 100),
      );
      return;
    }
    clientLog(
      "voice-mode",
      `over the voice, let go (unsure): ${bargeText(bargeRef.current)}`,
    );
    resetBarge();
    onDuckRef.current(false);
  });
  useEffect(() => {
    armExpiryRef.current = armExpiry;
  }, [armExpiry]);
  useEffect(
    () => () => {
      if (expiryRef.current !== null) clearTimeout(expiryRef.current);
    },
    [],
  );
  // A sentence starting to play over a kept word starts its deadline.
  useEffect(() => {
    if (audible) armExpiry();
  }, [audible, armExpiry]);

  /** One word event heard over the voice, judged. */
  const judge = useEventCallback((event: BargeEvent): void => {
    const step = bargeIn(bargeRef.current, event, {
      spoken: spokenRef.current(),
      voiced: lastVoiceAtRef.current > bargeSinceRef.current,
      audible: audibleRef.current,
    });
    bargeRef.current = step.state;
    armExpiry();
    const action = step.action;
    switch (action.kind) {
      case "duck":
        onDuckRef.current(true);
        break;
      case "unduck":
        onDuckRef.current(false);
        break;
      case "drop":
        clientLog(
          "voice-mode",
          `over the voice, dropped (${action.as}): ${action.text}`,
        );
        onDuckRef.current(false);
        resetBarge();
        break;
      case "cut": {
        const voiceAt = firstVoiceRef.current ?? performance.now();
        // A draft still going on: its next versions carry the echo again.
        cutEchoRef.current =
          event.kind === "partial" ? spokenRef.current() : null;
        resetBarge();
        onCutRef.current({ text: action.text, stop: action.stop, voiceAt });
        dispatch({
          kind: "cut-in",
          finals: action.finals,
          partial: action.partial,
        });
        break;
      }
      case "none":
        break;
    }
  });

  const session = useSpeechSession({
    engine: LISTEN_ENGINE,
    muted,
    onFinal: (text) => {
      if (deaf()) {
        clientLog("voice-mode", `heard before the hand-over, dropped: ${text}`);
        return;
      }
      if (overVoice()) {
        judge({ kind: "final", text });
        return;
      }
      const echo = cutEchoRef.current;
      cutEchoRef.current = null;
      dispatch({
        kind: "final",
        text: echo ? withoutEchoPrefix(text, echo) : text,
      });
    },
    onVoice: () => {
      if (deaf()) return;
      const now = performance.now();
      if (lastVoiceAtRef.current <= turnEndedAtRef.current)
        turnVoiceAtRef.current = now;
      // The start of this run of voice: a gap ends the run before it (the
      // tail of an "mm-hmm" judged away is not when the user cut in).
      const gap = now - lastVoiceAtRef.current > VOICE_RUN_GAP_MS;
      lastVoiceAtRef.current = now;
      if (!voicedRef.current) {
        voicedRef.current = true;
        setVoiced(true);
        armVoicedRef.current?.();
      }
      if (overVoice() && (firstVoiceRef.current === null || gap))
        firstVoiceRef.current = now;
    },
  });
  const sessionRef = useLatestRef(session);
  useEffect(() => {
    settleRef.current = () => sessionRef.current.settle();
  }, [sessionRef]);

  // The engine's draft, as it changes.
  const partial =
    session.state.kind === "listening" || session.state.kind === "finishing"
      ? session.state.partial
      : "";
  useEffect(() => {
    if (deferredRef.current || discardingRef.current) return;
    if (overVoice()) {
      judge({ kind: "partial", text: partial });
      return;
    }
    const echo = cutEchoRef.current;
    dispatch({
      kind: "partial",
      text: echo ? withoutEchoPrefix(partial, echo) : partial,
    });
  }, [partial, dispatch, judge, overVoice]);

  // The voice ended on its own (or began): what was heard over it and not
  // judged away starts the user's turn — an answer said as the voice stops
  // is theirs, never clipped. Echo and noise are dropped.
  useEffect(() => {
    if (voicing) {
      voiceStoppedAtRef.current = Number.POSITIVE_INFINITY;
      resetBarge();
      return;
    }
    voiceStoppedAtRef.current = performance.now();
    const pending = bargeRef.current;
    const text = bargeText(pending);
    const voiced = lastVoiceAtRef.current > bargeSinceRef.current;
    resetBarge();
    onDuckRef.current(false);
    if (!text) return;
    const judged = classifyOverlap(text, {
      spoken: spokenRef.current(),
      voiced,
    });
    if (judged === "echo" || judged === "noise") {
      clientLog(
        "voice-mode",
        `as the voice ended, dropped (${judged}): ${text}`,
      );
      return;
    }
    dispatch({
      kind: "cut-in",
      finals: pending.finals,
      partial: pending.partial,
    });
  }, [voicing, dispatch, resetBarge, onDuckRef, spokenRef]);

  // The pause: no voice for END_OF_TURN_PAUSE_MS while hearing. One timer,
  // due a pause after the voice was last heard; voice since moves it on.
  const heard = heardText(state);
  useEffect(() => {
    if (state.phase !== "hearing") return;
    let timer: ReturnType<typeof setTimeout>;
    const arm = (): void => {
      const quietFor = performance.now() - lastVoiceAtRef.current;
      if (quietFor >= END_OF_TURN_PAUSE_MS) dispatch({ kind: "pause" });
      else timer = setTimeout(arm, END_OF_TURN_PAUSE_MS - quietFor);
    };
    arm();
    return () => clearTimeout(timer);
  }, [state.phase, dispatch]);

  // A held turn: sent as it is after HELD_PAUSE_MS with no voice.
  useEffect(() => {
    if (state.phase !== "holding") return;
    let timer: ReturnType<typeof setTimeout>;
    const arm = (): void => {
      const quietFor = performance.now() - lastVoiceAtRef.current;
      if (quietFor >= HELD_PAUSE_MS) dispatch({ kind: "held-pause" });
      else timer = setTimeout(arm, HELD_PAUSE_MS - quietFor);
    };
    arm();
    return () => clearTimeout(timer);
  }, [state.phase, dispatch]);

  // The hand-over: what this session heard while deferred is the other
  // ear's — settled out of its draft and dropped, then it listens for real.
  const wasDeferredRef = useRef(deferred);
  useEffect(() => {
    const was = wasDeferredRef.current;
    wasDeferredRef.current = deferred;
    if (deferred || !was) return;
    const s = sessionRef.current;
    if (s.state.kind !== "listening") return;
    discardingRef.current = true;
    s.settle().then(
      () => {
        discardingRef.current = false;
        clientLog("voice-mode", "took the microphone over: listening");
      },
      (err: unknown) => {
        discardingRef.current = false;
        if (err instanceof SpeechSettleAbandonedError) return;
        throw err;
      },
    );
  }, [deferred, sessionRef]);

  const ready = setup.kind === "ready";
  const active =
    session.state.kind !== "idle" && session.state.kind !== "error";

  const begin = (): void => {
    if (!ready || active) return;
    session.start();
  };

  // Open once set up, if the press came before (sticky activation by then).
  useEffect(() => {
    if (on && ready && session.state.kind === "idle")
      sessionRef.current.start();
  }, [on, ready, session.state.kind, sessionRef]);

  // Off: what was heard of an unsent turn dropped, the mute lifted…
  const [wasOn, setWasOn] = useState(on);
  if (wasOn !== on) {
    setWasOn(on);
    if (!on) {
      setState(QUIET);
      setMuted(false);
    }
  }
  // …and the microphone closed.
  useEffect(() => {
    if (on) return;
    stateRef.current = QUIET;
    bargeRef.current = NO_BARGE;
    sessionRef.current.stop();
  }, [on, sessionRef]);

  return {
    setup,
    install,
    session: session.state,
    phase: state.phase,
    heard,
    voiced,
    muted,
    toggleMute: () => setMuted((m) => !m),
    begin,
  };
}
