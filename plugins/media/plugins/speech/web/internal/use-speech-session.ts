import { useEffect, useRef, useState } from "react";
import { useLatestRef } from "@plugins/primitives/plugins/latest-ref/web";
import { useReconnectingWebSocket } from "@plugins/primitives/plugins/networking/web";
import {
  openAudioContext,
  type OwnedAudioContext,
} from "@plugins/primitives/plugins/dom/plugins/audio-context/web";
import {
  SPEECH_PROTOCOL,
  SPEECH_SAMPLE_RATE,
  SPEECH_WS_PATH,
  SpeechHostMessageSchema,
  type SpeechClientMessage,
  type SpeechErrorKind,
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

/**
 * One speech-to-text session against the local speech host: `start()` opens
 * the microphone and the session, every settled piece of text is handed to
 * `onFinal`, `stop()` closes the microphone and waits for the last words.
 * Nothing is loaded or connected until `start()`.
 */
export function useSpeechSession(opts: {
  engine: string;
  onFinal: (text: string) => void;
}): {
  state: SpeechSessionState;
  start: () => void;
  stop: () => void;
} {
  const [state, setState] = useState<SpeechSessionState>({ kind: "idle" });
  const optsRef = useLatestRef(opts);
  const captureRef = useRef<Capture | null>(null);
  // Bumped by every start/stop: a microphone granted after its session ended
  // is released at once.
  const generationRef = useRef(0);

  const ws = useReconnectingWebSocket({
    path: SPEECH_WS_PATH,
    binaryType: "arraybuffer",
    enabled: ACTIVE.has(state.kind),
    onOpen(socket) {
      const open: SpeechClientMessage = {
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
      const msg = SpeechHostMessageSchema.parse(JSON.parse(ev.data));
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
        case "done":
          setState({ kind: "idle" });
          break;
        case "error":
          generationRef.current++;
          release(captureRef.current);
          captureRef.current = null;
          setState({ kind: "error", error: msg.kind, message: msg.message });
          break;
      }
    },
  });

  useEffect(
    () => () => {
      generationRef.current++;
      release(captureRef.current);
      captureRef.current = null;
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
      ws.current?.send(encoder.encode(e.data).buffer as ArrayBuffer);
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
      setState({ kind: "idle" });
      return;
    }
    // While warming, what was said is buffered by the host: still settle it.
    const finish: SpeechClientMessage = { t: "finish" };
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

  return { state, start, stop };
}
