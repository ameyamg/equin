import { useEffect, useRef, useState } from "react";
import { useLatestRef } from "@plugins/primitives/plugins/latest-ref/web";
import { useOneShotWebSocket } from "@plugins/primitives/plugins/networking/web";
import {
  openAudioContext,
  type OwnedAudioContext,
} from "@plugins/primitives/plugins/dom/plugins/audio-context/web";
import {
  SPEECH_PROTOCOL,
  SPEECH_SAMPLE_RATE,
  SPEECH_WS_PATH,
  TranscribeHostMessageSchema,
  type SpeechErrorKind,
  type SpeechOpen,
  type TranscribeClientMessage,
  NEW_VOICE_GATE,
  frameRms,
  gateFrame,
  type VoiceGate,
} from "../../core";
import { CAPTURE_PROCESSOR, captureWorkletUrl } from "./capture-worklet";
import { PcmEncoder } from "./pcm";

/** Where one speech session is. */
export type SpeechSessionState =
  | { kind: "idle" }
  /** Asking for the microphone and opening the session. */
  | { kind: "starting" }
  /** The host is loading its model; what is said is buffered meanwhile. */
  | { kind: "warming" }
  | { kind: "listening"; partial: string }
  /** The microphone is off; the host is settling the last words. */
  | { kind: "finishing"; partial: string }
  | {
      kind: "error";
      error: SpeechErrorKind | "microphone";
      message: string;
    }
  /**
   * No speech host behind this subtree (an in-browser server: the demo).
   * `start()` does nothing.
   */
  | { kind: "unavailable" };

/** One object, so a consumer comparing states by identity sees no change. */
const UNAVAILABLE = { kind: "unavailable" } as const;

/** The handle of a socket this subtree cannot open: never one. */
const NO_SOCKET = { current: null } as const;

const ACTIVE = new Set<SpeechSessionState["kind"]>([
  "starting",
  "warming",
  "listening",
  "finishing",
]);

interface Capture {
  /** Null until the microphone is granted. */
  stream: MediaStream | null;
  audio: OwnedAudioContext;
}

function release(capture: Capture | null): void {
  if (!capture) return;
  for (const track of capture.stream?.getTracks() ?? []) track.stop();
  capture.audio.close();
}

function micMessage(err: unknown): string {
  if (err instanceof DOMException) {
    if (err.name === "NotAllowedError") return "Microphone access denied";
    if (err.name === "NotFoundError") return "No microphone found";
    if (err.name === "NotSupportedError" || err.name === "NotReadableError") {
      return `The microphone could not be opened (${err.name})`;
    }
  }
  return err instanceof Error ? err.message : String(err);
}

/** A `settle()` waiting for its `settled`. */
interface PendingSettle {
  resolve: () => void;
  reject: (err: Error) => void;
}

/** A `judge()` waiting for its `judged`. */
interface PendingJudge {
  resolve: (complete: number) => void;
  reject: (err: Error) => void;
}

/** Thrown to a `settle()` or `judge()` whose session ended before it was answered. */
export class SpeechSettleAbandonedError extends Error {}

/**
 * One speech-to-text session against the local speech host: `start()` opens
 * the microphone and the session, every settled piece of text is handed to
 * `onFinal`, `stop()` closes the microphone and waits for the last words.
 * `settle()` makes everything said so far final while the session goes on:
 * it resolves once those finals were handed to `onFinal` (rejects with
 * `SpeechSettleAbandonedError` if the session ends first). With a `turn`
 * engine, `judge(from)` asks whether the turn since sample `from` sounds
 * finished (see `onVoice`'s `at`). Nothing is loaded
 * or connected until `start()`. The session is one-shot: a socket lost
 * before `done` is an error, never a silent new session.
 */
export function useSpeechSession(opts: {
  engine: string;
  onFinal: (text: string) => void;
  /** A turn engine (`core/engines.ts`): the session can then `judge`. Read at `start()`. */
  turn?: string;
  /**
   * While true, the microphone reaches the host as silence: the session, its
   * clock and its pending words go on (silence settles them), but nothing
   * said meanwhile is heard — a muted mic, or a voice playing that the mic
   * must not take for the user. Read per audio frame.
   */
  muted?: boolean;
  /**
   * Called for each captured frame that carries voice — its level well
   * above the room's floor (`core/voice-gate.ts`) — never while `muted`. For a caller that decides a
   * pause ends a turn: the engine's draft trails the voice by a second or
   * two, so a pause in the TEXT is no pause in the speech. `at` is where the
   * frame starts in the session's audio, in samples — what `judge` takes.
   */
  onVoice?: (at: number) => void;
  /**
   * Called with each new draft (`partial`), in order with `onFinal` and
   * with what `settle` / `judge` resolve — for a caller whose decision reads
   * the draft (the state's `partial` reaches it a render later, after a
   * `settled` that came behind it).
   */
  onPartial?: (text: string) => void;
}): {
  state: SpeechSessionState;
  start: () => void;
  settle: () => Promise<void>;
  /**
   * The turn engine's verdict on the audio from sample `from` to now: the
   * chance (0–1) the speaker has finished. Only with `turn`.
   */
  judge: (from: number) => Promise<number>;
  stop: () => void;
} {
  const [state, setState] = useState<SpeechSessionState>({ kind: "idle" });
  const optsRef = useLatestRef(opts);
  const captureRef = useRef<Capture | null>(null);
  // Bumped by every start/stop: a microphone granted after its session ended
  // is released at once.
  const generationRef = useRef(0);
  const settlesRef = useRef<PendingSettle[]>([]);
  const judgesRef = useRef<PendingJudge[]>([]);
  // Samples sent this session: the position `onVoice` and `judge` count in,
  // the same count as the host's.
  const sentRef = useRef(0);

  function abandonSettles(why: string): void {
    for (const s of settlesRef.current.splice(0)) {
      s.reject(new SpeechSettleAbandonedError(why));
    }
    for (const j of judgesRef.current.splice(0)) {
      j.reject(new SpeechSettleAbandonedError(why));
    }
  }

  /** The session is over on an error: the microphone off, the socket shut. */
  function failSession(error: SpeechErrorKind, message: string): void {
    generationRef.current++;
    release(captureRef.current);
    captureRef.current = null;
    ws.current?.close();
    abandonSettles(message);
    setState({ kind: "error", error, message });
  }

  const socket = useOneShotWebSocket({
    path: SPEECH_WS_PATH,
    binaryType: "arraybuffer",
    enabled: ACTIVE.has(state.kind),
    onLost(lost) {
      failSession(
        "failed",
        lost.opened
          ? `The speech session ended unexpectedly (close ${lost.code}${lost.reason ? `: ${lost.reason}` : ""}); what was said since the last words shown is lost.`
          : `The speech service could not be reached (close ${lost.code}).`,
      );
    },
    onOpen(socket) {
      const { engine, turn } = optsRef.current;
      const open: SpeechOpen = {
        t: "open",
        protocol: SPEECH_PROTOCOL,
        capability: "transcribe",
        engine,
        ...(turn === undefined ? {} : { turn }),
      };
      socket.send(JSON.stringify(open));
    },
    onMessage(ev) {
      if (typeof ev.data !== "string") {
        throw new Error("useSpeechSession: the host sent a binary message");
      }
      const msg = TranscribeHostMessageSchema.parse(JSON.parse(ev.data));
      switch (msg.t) {
        case "warming":
          setState((s) => (s.kind === "starting" ? { kind: "warming" } : s));
          break;
        case "ready":
          setState((s) =>
            s.kind === "starting" || s.kind === "warming"
              ? { kind: "listening", partial: "" }
              : s,
          );
          break;
        case "partial":
          optsRef.current.onPartial?.(msg.text);
          setState((s) =>
            s.kind === "listening" || s.kind === "finishing"
              ? { ...s, partial: msg.text }
              : s,
          );
          break;
        case "final":
          if (msg.text !== "") optsRef.current.onFinal(msg.text);
          setState((s) =>
            s.kind === "listening" || s.kind === "finishing"
              ? { ...s, partial: "" }
              : s,
          );
          break;
        case "settled": {
          const settle = settlesRef.current.shift();
          if (!settle) {
            throw new Error("useSpeechSession: `settled` with no settle asked");
          }
          settle.resolve();
          break;
        }
        case "judged": {
          const judge = judgesRef.current.shift();
          if (!judge) {
            throw new Error("useSpeechSession: `judged` with no judge asked");
          }
          judge.resolve(msg.complete);
          break;
        }
        case "done":
          // The session's last message: the host's close after it is not a
          // loss.
          ws.current?.close();
          abandonSettles("The session finished before it settled.");
          setState({ kind: "idle" });
          break;
        case "error":
          failSession(msg.kind, msg.message);
          break;
      }
    },
  });
  const ws = socket.kind === "available" ? socket.handle : NO_SOCKET;

  useEffect(
    () => () => {
      generationRef.current++;
      release(captureRef.current);
      captureRef.current = null;
      abandonSettles("The session was unmounted.");
    },
    [],
  );

  async function openMicrophone(
    generation: number,
    capture: Capture,
  ): Promise<void> {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
      },
    });
    if (generation !== generationRef.current) {
      for (const track of stream.getTracks()) track.stop();
      return;
    }
    capture.stream = stream;
    const context = capture.audio.ctx;
    await context.audioWorklet.addModule(captureWorkletUrl());
    if (generation !== generationRef.current) return;
    const encoder = new PcmEncoder(context.sampleRate, SPEECH_SAMPLE_RATE);
    const node = new AudioWorkletNode(context, CAPTURE_PROCESSOR);
    // The room's floor, followed for this capture (the browser's processing
    // moves it within seconds of opening).
    let gate: VoiceGate = NEW_VOICE_GATE;
    node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      if (generation !== generationRef.current) return;
      const pcm = encoder.encode(e.data);
      const step = gateFrame(
        gate,
        frameRms(e.data),
        (e.data.length / context.sampleRate) * 1000,
      );
      gate = step.gate;
      // Silence of the same length, so the host's clock runs on.
      if (optsRef.current.muted) pcm.fill(0);
      else if (step.voice) optsRef.current.onVoice?.(sentRef.current);
      const socket = ws.current;
      if (!socket) return;
      socket.send(pcm.buffer as ArrayBuffer);
      sentRef.current += pcm.length;
    };
    context.createMediaStreamSource(stream).connect(node);
    // Pulled by the destination so it runs; it writes no output (silence).
    node.connect(context.destination);
  }

  function start(): void {
    if (socket.kind === "unavailable" || ACTIVE.has(state.kind)) return;
    const generation = ++generationRef.current;
    sentRef.current = 0;
    setState({ kind: "starting" });
    // Built and resumed inside the click: a context made after the
    // microphone prompt would have lost the gesture and stay suspended.
    const capture: Capture = { stream: null, audio: openAudioContext() };
    captureRef.current = capture;
    void capture.audio.requestResume();
    openMicrophone(generation, capture).catch((err: unknown) => {
      if (generation !== generationRef.current) return;
      generationRef.current++;
      release(captureRef.current);
      captureRef.current = null;
      setState({
        kind: "error",
        error: "microphone",
        message: micMessage(err),
      });
    });
  }

  function stop(): void {
    if (!ACTIVE.has(state.kind)) return;
    generationRef.current++;
    release(captureRef.current);
    captureRef.current = null;
    if (state.kind === "starting") {
      // No audio was sent yet: drop the session.
      abandonSettles("The session was stopped before it started.");
      setState({ kind: "idle" });
      return;
    }
    // While warming, what was said is buffered by the host: still settle it.
    const finish: TranscribeClientMessage = { t: "finish" };
    ws.current?.send(JSON.stringify(finish));
    setState((s) =>
      s.kind === "listening" || s.kind === "warming"
        ? {
            kind: "finishing",
            partial: s.kind === "listening" ? s.partial : "",
          }
        : s,
    );
  }

  function settle(): Promise<void> {
    if (!ACTIVE.has(state.kind) || state.kind === "finishing") {
      return Promise.reject(
        new SpeechSettleAbandonedError(`No session to settle (${state.kind}).`),
      );
    }
    const socket = ws.current;
    if (!socket)
      throw new Error("useSpeechSession: an active session has no socket");
    const message: TranscribeClientMessage = { t: "settle" };
    socket.send(JSON.stringify(message));
    return new Promise((resolve, reject) => {
      settlesRef.current.push({ resolve, reject });
    });
  }

  function judge(from: number): Promise<number> {
    if (optsRef.current.turn === undefined)
      throw new Error("useSpeechSession: `judge` needs a `turn` engine");
    if (!ACTIVE.has(state.kind) || state.kind === "finishing") {
      return Promise.reject(
        new SpeechSettleAbandonedError(`No session to judge (${state.kind}).`),
      );
    }
    const socket = ws.current;
    if (!socket)
      throw new Error("useSpeechSession: an active session has no socket");
    const start = Math.round(from);
    if (start < 0 || start > sentRef.current)
      throw new Error(
        `useSpeechSession: judge from sample ${start}, outside the ${sentRef.current} sent`,
      );
    const message: TranscribeClientMessage = { t: "judge", from: start };
    socket.send(JSON.stringify(message));
    return new Promise((resolve, reject) => {
      judgesRef.current.push({ resolve, reject });
    });
  }

  return {
    state: socket.kind === "unavailable" ? UNAVAILABLE : state,
    start,
    settle,
    judge,
    stop,
  };
}
