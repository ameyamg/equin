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
    };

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

/** Thrown to a `settle()` whose session ended before it settled. */
export class SpeechSettleAbandonedError extends Error {}

/**
 * The level (RMS, full scale 1) above which a captured frame carries voice:
 * about −40 dBFS, over a quiet room's noise floor (−50 to −60) and under
 * speech at a laptop's microphone (−30 to −15).
 */
export const VOICE_RMS = 0.01;

function rms(samples: Float32Array): number {
  let sum = 0;
  for (const v of samples) sum += v * v;
  return samples.length === 0 ? 0 : Math.sqrt(sum / samples.length);
}

/**
 * One speech-to-text session against the local speech host: `start()` opens
 * the microphone and the session, every settled piece of text is handed to
 * `onFinal`, `stop()` closes the microphone and waits for the last words.
 * `settle()` makes everything said so far final while the session goes on:
 * it resolves once those finals were handed to `onFinal` (rejects with
 * `SpeechSettleAbandonedError` if the session ends first). Nothing is loaded
 * or connected until `start()`. The session is one-shot: a socket lost
 * before `done` is an error, never a silent new session.
 */
export function useSpeechSession(opts: {
  engine: string;
  onFinal: (text: string) => void;
  /**
   * While true, the microphone reaches the host as silence: the session, its
   * clock and its pending words go on (silence settles them), but nothing
   * said meanwhile is heard — a muted mic, or a voice playing that the mic
   * must not take for the user. Read per audio frame.
   */
  muted?: boolean;
  /**
   * Called for each captured frame that carries voice — its RMS above
   * {@link VOICE_RMS} — never while `muted`. For a caller that decides a
   * pause ends a turn: the engine's draft trails the voice by a second or
   * two, so a pause in the TEXT is no pause in the speech.
   */
  onVoice?: () => void;
}): {
  state: SpeechSessionState;
  start: () => void;
  settle: () => Promise<void>;
  stop: () => void;
} {
  const [state, setState] = useState<SpeechSessionState>({ kind: "idle" });
  const optsRef = useLatestRef(opts);
  const captureRef = useRef<Capture | null>(null);
  // Bumped by every start/stop: a microphone granted after its session ended
  // is released at once.
  const generationRef = useRef(0);
  const settlesRef = useRef<PendingSettle[]>([]);

  function abandonSettles(why: string): void {
    for (const s of settlesRef.current.splice(0)) {
      s.reject(new SpeechSettleAbandonedError(why));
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

  const ws = useOneShotWebSocket({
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
      const open: SpeechOpen = {
        t: "open",
        protocol: SPEECH_PROTOCOL,
        capability: "transcribe",
        engine: optsRef.current.engine,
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
    node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      if (generation !== generationRef.current) return;
      const pcm = encoder.encode(e.data);
      // Silence of the same length, so the host's clock runs on.
      if (optsRef.current.muted) pcm.fill(0);
      else if (optsRef.current.onVoice && rms(e.data) > VOICE_RMS)
        optsRef.current.onVoice();
      ws.current?.send(pcm.buffer as ArrayBuffer);
    };
    context.createMediaStreamSource(stream).connect(node);
    // Pulled by the destination so it runs; it writes no output (silence).
    node.connect(context.destination);
  }

  function start(): void {
    if (ACTIVE.has(state.kind)) return;
    const generation = ++generationRef.current;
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

  return { state, start, settle, stop };
}
