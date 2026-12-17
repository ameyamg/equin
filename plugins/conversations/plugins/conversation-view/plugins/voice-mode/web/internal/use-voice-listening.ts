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
  QUIET,
  heardText,
  listen,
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
  /** The user's mute: the microphone reaches the engine as silence. */
  muted: boolean;
  toggleMute: () => void;
  /** Open the microphone — inside a press. */
  begin: () => void;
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
 * until they go on (`listen`, core). The pause is the VOICE's: no captured
 * frame carrying voice for `END_OF_TURN_PAUSE_MS` (`onVoice`). The engine's
 * draft trails the voice by a second or two, so timing it on the text cut a
 * turn in mid-sentence.
 *
 * `deaf`: the microphone reaches the engine as silence — the agent's voice
 * is playing, and what the microphone picks up then is that voice, never the
 * user's turn. (Talking over the agent is the next stage.)
 */
export function useVoiceListening({
  on,
  deaf,
  onTurn,
}: {
  on: boolean;
  deaf: boolean;
  onTurn: (turn: HeardTurn) => void;
}): VoiceListening {
  const { setup, install } = useSpeechSetup(LISTEN_ENGINE);
  const [muted, setMuted] = useState(false);
  const [state, setState] = useState<ListenState>(QUIET);
  const stateRef = useRef<ListenState>(QUIET);
  const lastVoiceAtRef = useRef(0);
  // When the last turn ended (sent or dropped): a turn is the user's only if
  // voice was heard after it.
  const turnEndedAtRef = useRef(0);
  const onTurnRef = useLatestRef(onTurn);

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
          break;
        }
        onTurnRef.current({
          text: step.action.text,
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

  const session = useSpeechSession({
    engine: LISTEN_ENGINE,
    muted: muted || deaf,
    onFinal: (text) => dispatch({ kind: "final", text }),
    onVoice: () => {
      lastVoiceAtRef.current = performance.now();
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
    dispatch({ kind: "partial", text: partial });
  }, [partial, dispatch]);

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
    sessionRef.current.stop();
  }, [on, sessionRef]);

  return {
    setup,
    install,
    session: session.state,
    phase: state.phase,
    heard,
    muted,
    toggleMute: () => setMuted((m) => !m),
    begin,
  };
}
