import { useEffect, useRef, useState } from "react";
import { useLatestRef } from "@plugins/primitives/plugins/latest-ref/web";
import { useOneShotWebSocket } from "@plugins/primitives/plugins/networking/web";
import {
  openAudioContext,
  type OwnedAudioContext,
} from "@plugins/primitives/plugins/dom/plugins/audio-context/web";
import {
  SPEECH_PROTOCOL,
  SPEECH_WS_PATH,
  SpeakHostMessageSchema,
  speakableBreak,
  speechVoice,
  voiceEngine,
  type SpeakClientMessage,
  type SpeechErrorKind,
  type SpeechOpen,
} from "../../core";
import { PcmPlayer, PLAYER_DEFAULTS } from "./pcm-player";

/** A sentence said in a speak session. */
export interface SpokenSentence {
  id: string;
  text: string;
}

/** The sentence playing now, and how far. */
export interface SpeakingNow extends SpokenSentence {
  /**
   * How much of it was heard (updated as each ~80 ms frame ends), in heard
   * time at the pace it plays: map it to the text by its ratio to
   * `durationMs`, never by a rate of speech.
   */
  playedMs: number;
  /** Its whole length as heard, once the voice has made all of it and it is scheduled. */
  durationMs: number | null;
  /** The pace it plays at (a sentence keeps the pace it started at). */
  pace: number;
}

/** Where one speak session is. */
export type SpeakSessionState =
  | { kind: "idle" }
  /** Opening the session. Sentences said meanwhile are queued. */
  | { kind: "starting" }
  /** The host is loading the voice. Sentences said meanwhile are queued. */
  | {
      kind: "warming";
    }
  /**
   * The voice is loaded. `now` is the sentence playing (null between
   * sentences or with nothing to say); `waiting` the ones said after it.
   * `stalled`: nothing has played for a moment although a sentence is owed —
   * the voice is generating slower than it speaks (a starved machine).
   * `reconnecting`: the link to the host dropped under a working session (a
   * backend restart) and a new session is being opened; what was wholly made
   * plays on, the rest is made again from its sentence's start.
   */
  | {
      kind: "ready";
      now: SpeakingNow | null;
      waiting: readonly SpokenSentence[];
      stalled: boolean;
      reconnecting: boolean;
    }
  /** `end()` was called: what is queued is said, then the session closes. */
  | {
      kind: "ending";
      now: SpeakingNow | null;
      waiting: readonly SpokenSentence[];
      stalled: boolean;
      reconnecting: boolean;
    }
  | { kind: "error"; error: SpeechErrorKind; message: string }
  /**
   * No speech host behind this subtree (an in-browser server: the demo).
   * `start()` does nothing.
   */
  | { kind: "unavailable" };

/** What `stop()` silenced. */
export interface SpeakStopped {
  /** The sentence that was playing, and how much of it was heard. */
  cut: (SpokenSentence & { playedMs: number }) | null;
  /** The sentences said that were never heard, in order. */
  dropped: readonly SpokenSentence[];
}

/** The session's own part of its state; playback adds the rest. */
type Phase =
  | { kind: "idle" }
  | { kind: "starting" }
  | { kind: "warming" }
  | { kind: "ready" }
  | { kind: "ending" }
  | { kind: "error"; error: SpeechErrorKind; message: string };

/** The handle of a socket this subtree cannot open: never one. */
const NO_SOCKET = { current: null } as const;

const OPEN = new Set<SpeakSessionState["kind"]>([
  "starting",
  "warming",
  "ready",
  "ending",
]);

/**
 * One text-to-speech session against the local speech host, in one voice
 * (`core/voices.ts`). `start()` — call it inside the user's gesture, so the
 * page may play sound — opens the playback and the session; `say(text)`
 * queues one sentence (`speakableSentences` cuts streamed markdown into
 * them) and returns its id; each is played as the voice makes it, with a
 * short pause between sentences. `stop()` silences at once, drops everything
 * queued and says what was heard; the session stays open for the next
 * `say`. `end()` says what is queued, then closes. Nothing is loaded or
 * connected before `start()`.
 *
 * A lost link is never a silent new session. A session that never got ready
 * fails (`error`). One that was working — the voice ready — when its link
 * dropped without the host saying why (a backend restart: the host and its
 * relay are the backend's) opens ONE new session at once, on the same
 * playback (no new gesture), state `reconnecting` meanwhile: sentences the
 * voice had wholly made play on, the rest is said again from its start, in
 * order, under the same ids. A new session lost before it is ready fails.
 *
 * Switching voice is a new session (`voice` is read by `start()`). `pace`
 * (`SPEECH_PACES`; 1 is the voice's own) is not: a change is heard from the
 * next sentence on.
 */
export function useSpeakSession(opts: {
  voice: string;
  /** How much faster than its own the voice is played, its pitch kept. */
  pace: number;
  /**
   * A sentence starts playing: heard in `inMs` (the pause after the
   * sentence before it, or a few ms when nothing was playing).
   */
  onStarted?: (sentence: SpokenSentence, inMs: number) => void;
  /** A sentence played to its end. */
  onPlayed?: (sentence: SpokenSentence) => void;
}): {
  state: SpeakSessionState;
  start: () => void;
  say: (text: string) => string;
  stop: () => SpeakStopped;
  /**
   * Turn the voice down while someone may be talking over it (`true`), or
   * back up. A `stop()` brings it back up for what is said next.
   */
  duck: (on: boolean) => void;
  end: () => void;
} {
  const [phase, setPhaseState] = useState<Phase>({ kind: "idle" });
  // The phase as of the last call, for calls made before the next render (a
  // `say()` in the same click as `start()`).
  const kindRef = useRef<Phase["kind"]>("idle");
  function setPhase(next: Phase): void {
    kindRef.current = next.kind;
    setPhaseState(next);
  }
  // The player's snapshot with each sentence's text, republished on change.
  const [view, setView] = useState<PlaybackView>(EMPTY_VIEW);
  const optsRef = useLatestRef(opts);
  const audioRef = useRef<OwnedAudioContext | null>(null);
  const playerRef = useRef<PcmPlayer | null>(null);
  /** Every sentence said and not played or dropped, by id. */
  const textsRef = useRef(new Map<string, string>());
  /** Said before the voice was ready: handed to the player on `ready`. */
  const unplayedRef = useRef<string[]>([]);
  /** The sentence the host is sending audio for. */
  const currentRef = useRef<string | null>(null);
  /** Stops sent and not answered: the host's messages until then are stale. */
  const stopsRef = useRef(0);
  const nextIdRef = useRef(0);
  const doneRef = useRef(false);
  /**
   * Messages sent before the socket existed (a `say` right after `start()`),
   * or while a new session is being opened after a lost link.
   */
  const outboxRef = useRef<string[]>([]);
  /** The server-side session the socket is for: bumped to open a new one. */
  const [session, setSession] = useState(0);
  /** This session's voice said `ready`: a lost link reopens it. */
  const readyRef = useRef(false);
  /** A lost link is being replaced: sends wait in the outbox. */
  const [reconnecting, setReconnectingState] = useState(false);
  const reconnectingRef = useRef(false);
  function setReconnecting(on: boolean): void {
    reconnectingRef.current = on;
    setReconnectingState(on);
  }

  function publish(): void {
    setView(viewOf(playerRef.current, textsRef.current));
  }

  function send(message: SpeakClientMessage): void {
    const socket = ws.current;
    if (socket && !reconnectingRef.current)
      socket.send(JSON.stringify(message));
    else outboxRef.current.push(JSON.stringify(message));
  }

  function teardown(): void {
    playerRef.current?.close();
    playerRef.current = null;
    audioRef.current?.close();
    audioRef.current = null;
    textsRef.current.clear();
    unplayedRef.current = [];
    currentRef.current = null;
    stopsRef.current = 0;
    doneRef.current = false;
    outboxRef.current = [];
    readyRef.current = false;
    reconnectingRef.current = false;
    setReconnectingState(false);
    setView(EMPTY_VIEW);
  }

  /**
   * The link dropped under a working session: a new session, on the same
   * playback. What the voice had not wholly made is said again, in order,
   * then `finish` if `end()` was called and not answered.
   */
  function reopen(): void {
    const player = playerRef.current;
    if (!player)
      throw new Error("useSpeakSession: a ready session has no player");
    readyRef.current = false;
    currentRef.current = null;
    // The old session's stops died with it; what they silenced stays silent.
    stopsRef.current = 0;
    const again = player.remake();
    outboxRef.current = [
      ...again.map((id) =>
        JSON.stringify({
          t: "say",
          id,
          text: textsRef.current.get(id) ?? "",
        } satisfies SpeakClientMessage),
      ),
      ...(kindRef.current === "ending" && !doneRef.current
        ? [JSON.stringify({ t: "finish" } satisfies SpeakClientMessage)]
        : []),
    ];
    setReconnecting(true);
    setSession((n) => n + 1);
    publish();
  }

  function fail(error: SpeechErrorKind, message: string): void {
    ws.current?.close();
    teardown();
    setPhase({ kind: "error", error, message });
  }

  /** `end()`'s last step: the host is done and everything said was heard. */
  function closeIfDone(): void {
    if (!doneRef.current || !(playerRef.current?.idle ?? true)) return;
    ws.current?.close();
    teardown();
    setPhase({ kind: "idle" });
  }

  const socket = useOneShotWebSocket({
    path: SPEECH_WS_PATH,
    binaryType: "arraybuffer",
    enabled: OPEN.has(phase.kind),
    session,
    onLost(lost) {
      // `done` came: the host owes nothing more, only playback is left.
      if (doneRef.current) return;
      if (
        lost.opened &&
        readyRef.current &&
        (kindRef.current === "ready" || kindRef.current === "ending")
      ) {
        reopen();
        return;
      }
      fail(
        "failed",
        lost.opened
          ? `The speech session ended unexpectedly (close ${lost.code}${lost.reason ? `: ${lost.reason}` : ""}).`
          : `The speech service could not be reached (close ${lost.code}).`,
      );
    },
    onOpen(socket) {
      const open: SpeechOpen = {
        t: "open",
        protocol: SPEECH_PROTOCOL,
        capability: "speak",
        voice: optsRef.current.voice,
      };
      socket.send(JSON.stringify(open));
      for (const message of outboxRef.current.splice(0)) socket.send(message);
      reconnectingRef.current = false;
    },
    onMessage(ev) {
      if (typeof ev.data !== "string") {
        const id = currentRef.current;
        if (stopsRef.current > 0) return;
        if (id === null)
          throw new Error("useSpeakSession: audio before `started`");
        playerRef.current?.push(id, new Int16Array(ev.data as ArrayBuffer));
        return;
      }
      const msg = SpeakHostMessageSchema.parse(JSON.parse(ev.data));
      switch (msg.t) {
        case "warming":
          if (kindRef.current === "starting") setPhase({ kind: "warming" });
          break;
        case "ready":
          ready(msg.sampleRate);
          break;
        case "started":
          if (stopsRef.current > 0) break;
          currentRef.current = msg.id;
          break;
        case "spoken":
          if (stopsRef.current > 0) break;
          currentRef.current = null;
          playerRef.current?.end(msg.id);
          break;
        case "stopped":
          stopsRef.current--;
          currentRef.current = null;
          break;
        case "done":
          doneRef.current = true;
          closeIfDone();
          break;
        case "error":
          fail(msg.kind, msg.message);
          break;
      }
    },
  });
  const ws = socket.kind === "available" ? socket.handle : NO_SOCKET;

  function ready(sampleRate: number): void {
    const audio = audioRef.current;
    if (!audio) throw new Error("useSpeakSession: `ready` with no playback");
    if (sampleRate !== audio.ctx.sampleRate) {
      throw new Error(
        `useSpeakSession: the voice speaks at ${sampleRate} Hz, the catalogue says ${audio.ctx.sampleRate}`,
      );
    }
    readyRef.current = true;
    if (playerRef.current) {
      // A session opened after a lost link: the playback carries on.
      setReconnecting(false);
      return;
    }
    const player = new PcmPlayer(audio.ctx, {
      sampleRate,
      ...PLAYER_DEFAULTS,
      pace: optsRef.current.pace,
      onChange: publish,
      onStarted: (id, inMs) => {
        const text = textsRef.current.get(id);
        if (text !== undefined) optsRef.current.onStarted?.({ id, text }, inMs);
      },
      onPlayed: (id) => {
        const text = textsRef.current.get(id);
        textsRef.current.delete(id);
        if (text !== undefined) optsRef.current.onPlayed?.({ id, text });
        closeIfDone();
      },
    });
    playerRef.current = player;
    for (const id of unplayedRef.current.splice(0)) {
      player.expect(id, speakableBreak(textsRef.current.get(id) ?? ""));
    }
    if (kindRef.current === "starting" || kindRef.current === "warming") {
      setPhase({ kind: "ready" });
    }
  }

  useEffect(
    () => () => {
      teardown();
    },
    [],
  );

  // A new pace is heard from the next sentence on.
  useEffect(() => {
    playerRef.current?.setPace(opts.pace);
  }, [opts.pace]);

  function start(): void {
    if (socket.kind === "unavailable" || OPEN.has(kindRef.current)) return;
    const engine = voiceEngine(speechVoice(optsRef.current.voice));
    teardown();
    // Built and resumed inside the click, at the voice's own rate: no
    // resampling per frame, and the gesture lets it play.
    const audio = openAudioContext({
      sampleRate: engine.sampleRate,
      latencyHint: "interactive",
    });
    audioRef.current = audio;
    void audio.requestResume();
    setPhase({ kind: "starting" });
  }

  function say(text: string): string {
    const kind = kindRef.current;
    if (!OPEN.has(kind) || kind === "ending") {
      throw new Error(`useSpeakSession: say() on a ${kind} session`);
    }
    if (text.trim() === "")
      throw new Error("useSpeakSession: say() with no text");
    const id = `s${++nextIdRef.current}`;
    textsRef.current.set(id, text);
    send({ t: "say", id, text });
    if (playerRef.current) playerRef.current.expect(id, speakableBreak(text));
    else unplayedRef.current.push(id);
    publish();
    return id;
  }

  function stop(): SpeakStopped {
    if (!OPEN.has(kindRef.current)) return { cut: null, dropped: [] };
    const sentence = (id: string): SpokenSentence => ({
      id,
      text: textsRef.current.get(id) ?? "",
    });
    const silenced = playerRef.current?.stop() ?? {
      cut: null,
      dropped: unplayedRef.current,
    };
    const stopped: SpeakStopped = {
      cut: silenced.cut && {
        ...sentence(silenced.cut.id),
        playedMs: silenced.cut.playedMs,
      },
      dropped: silenced.dropped.map(sentence),
    };
    textsRef.current.clear();
    unplayedRef.current = [];
    currentRef.current = null;
    stopsRef.current++;
    send({ t: "stop" });
    publish();
    return stopped;
  }

  function duck(on: boolean): void {
    playerRef.current?.duck(on);
  }

  function end(): void {
    if (!OPEN.has(kindRef.current) || kindRef.current === "ending") return;
    send({ t: "finish" });
    setPhase({ kind: "ending" });
  }

  const state: SpeakSessionState =
    socket.kind === "unavailable"
      ? { kind: "unavailable" }
      : phase.kind === "ready" || phase.kind === "ending"
        ? { kind: phase.kind, ...view, reconnecting }
      : phase;
  return { state, start, say, stop, duck, end };
}

interface PlaybackView {
  now: SpeakingNow | null;
  waiting: readonly SpokenSentence[];
  stalled: boolean;
}

const EMPTY_VIEW: PlaybackView = { now: null, waiting: [], stalled: false };

function viewOf(
  player: PcmPlayer | null,
  texts: ReadonlyMap<string, string>,
): PlaybackView {
  if (!player) return EMPTY_VIEW;
  const snap = player.snapshot();
  const sentence = (id: string): SpokenSentence => ({
    id,
    text: texts.get(id) ?? "",
  });
  return {
    now: snap.now && { ...snap.now, ...sentence(snap.now.id) },
    waiting: snap.waiting.map(sentence),
    stalled: snap.stalled,
  };
}
