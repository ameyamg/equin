import { useEffect, useMemo, useRef, useState } from "react";
import type { PartialMessage } from "@plugins/conversations/core";
import {
  setReadAloud,
  type ReadAloudMark,
} from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/assistant-text/web";
import {
  PHONON_EN_DEFAULT_VOICE,
  type SpeechPace,
  type SpeechVoice,
} from "@plugins/media/plugins/speech/core";
import {
  usePreferredPace,
  usePreferredVoice,
  useSpeakSession,
  useSpeechSetup,
  type SpeakSessionState,
  type SpeechSetup,
} from "@plugins/media/plugins/speech/web";
import { clientLog } from "@plugins/primitives/plugins/log-channels/web";
import { useLatestRef } from "@plugins/primitives/plugins/latest-ref/web";
import {
  questionSentences,
  readStep,
  startReading,
  type SpokenQuestion,
  type LostTail,
  type ReaderState,
  type ReadingMessage,
  type Utterance,
} from "../../core";
import {
  useVoiceListening,
  type HeardTurn,
  type VoiceListening,
} from "./use-voice-listening";

/**
 * The streamed reply as voice mode sees it: not known yet, a value (null when
 * no message is being written), or no computer behind the page to stream it.
 */
export type VoiceFeed =
  | { kind: "loading" }
  | { kind: "ready"; value: PartialMessage | null }
  /** The stream of the reply failed: nothing more is read until it is back. */
  | { kind: "error"; message: string }
  | { kind: "unavailable" };

/** A sentence handed to the voice, and what became of it. */
interface SaidSentence extends Utterance {
  /** The speak session's id for it. */
  id: string;
  fate: "queued" | "heard" | "dropped";
}

/** An open AskUserQuestion call, to be said once. */
export interface OpenQuestion {
  toolUseId: string;
  questions: readonly SpokenQuestion[];
}

/** What voice mode is doing, for its surface. */
export interface VoiceMode {
  voice: SpeechVoice;
  pickVoice: (id: string) => void;
  /** The pace replies are played at (the setting; 1 until it is known). */
  pace: SpeechPace;
  /** Makes `pace` the setting: heard from the next sentence on. */
  pickPace: (pace: SpeechPace) => void;
  /** Both engines' setup: the voice's, then the ear's (the first not ready). */
  setup: SpeechSetup;
  /** The voice's own setup and the ear's, for the setup rows. */
  setups: { voice: SpeechSetup; ear: SpeechSetup };
  install: () => void;
  session: SpeakSessionState;
  /** The microphone: the user's turns, heard and sent. */
  listening: VoiceListening;
  /** Start the voice and the microphone — inside a press. */
  begin: () => void;
  /** A reply's rest was lost since the voice last spoke: it stays on screen unread. */
  lostSinceSpoken: boolean;
}

/** Log channel for voice mode's timings (`~/.equin/worktrees/<wt>/logs/voice-mode.jsonl`). */
const LOG = "voice-mode";

/**
 * How long the microphone stays deaf after the voice falls silent: the room's
 * echo of the last word, which the browser's echo cancellation may leave.
 */
const ECHO_TAIL_MS = 300;

/** The language replies are read in (the only one the catalogue speaks today). */
const REPLY_LANGUAGE = "en";

const OPEN = new Set<SpeakSessionState["kind"]>([
  "starting",
  "warming",
  "ready",
]);

/**
 * Voice mode for one conversation: while `on`, every reply the main agent
 * writes from now on is said sentence by sentence as it streams (`readStep`),
 * and the transcript is told how far each was heard (`setReadAloud`: the words
 * not said yet faint, a lost tail marked "Not read aloud").
 *
 * The reader runs while the voice is open: turning on (or restarting after
 * an error) takes the value on screen at that moment as already read.
 */
export function useVoiceMode({
  conversationId,
  on,
  feed,
  questions,
  onTurn,
}: {
  conversationId: string;
  on: boolean;
  feed: VoiceFeed;
  /** The agent's open questions (null: not known yet). Each is said once. */
  questions: readonly OpenQuestion[] | null;
  /** A turn the user spoke is over: send it (with the voice it will be answered in). */
  onTurn: (turn: HeardTurn, voice: SpeechVoice) => void;
}): VoiceMode {
  // The user's voice (a setting, so it holds across reloads and tabs). Not
  // known yet → its setup is loading, so no session opens: the default stands
  // in only for the engine and language the setup panel reads.
  const preferred = usePreferredVoice(REPLY_LANGUAGE);
  const voice =
    preferred.kind === "ready" ? preferred.voice : PHONON_EN_DEFAULT_VOICE;
  const voiceId = voice.id;
  const speechSetup = useSpeechSetup(voice.engine);
  // The pace: a setting too. Not known yet → no session opens (as for the
  // voice), so the stand-in 1 is never heard.
  const preferredPace = usePreferredPace();
  const pace = preferredPace.kind === "ready" ? preferredPace.pace : 1;
  const voiceSetup: { setup: SpeechSetup; install: () => void } = {
    setup:
      preferred.kind === "ready" && preferredPace.kind === "ready"
        ? speechSetup.setup
        : { kind: "loading" },
    install: speechSetup.install,
  };
  const [said, setSaid] = useState<readonly SaidSentence[]>([]);
  /**
   * The message last read — kept after its stream ends, while the voice
   * still says what it was handed of it. `cut`: its tail never came.
   */
  const [reading, setReading] = useState<ReadingMessage | null>(null);
  const [cut, setCut] = useState<LostTail | null>(null);
  /** Older cut messages, drawn whole with their note. */
  const [lost, setLost] = useState<readonly LostTail[]>([]);
  const [lostSinceSpoken, setLostSinceSpoken] = useState(false);
  /** When each sentence was handed to the voice, for its latency. */
  const saidAtRef = useRef(new Map<string, number>());

  const speak = useSpeakSession({
    voice: voiceId,
    pace,
    onStarted(sentence, inMs) {
      setLostSinceSpoken(false);
      const at = saidAtRef.current.get(sentence.id);
      if (at !== undefined) {
        const ms = Math.round(performance.now() + inMs - at);
        clientLog(
          LOG,
          `${conversationId} sentence ${sentence.id} heard ${ms} ms after it was handed to the voice (its queue included): ${JSON.stringify(sentence.text.slice(0, 60))}`,
        );
      }
    },
    onPlayed(sentence) {
      saidAtRef.current.delete(sentence.id);
      setSaid((all) =>
        all.map((s) => (s.id === sentence.id ? { ...s, fate: "heard" } : s)),
      );
    },
  });
  const speakRef = useLatestRef(speak);
  const open = OPEN.has(speak.state.kind);

  // ── The ear ────────────────────────────────────────────────────────────
  // Deaf while the voice plays (and its echo's tail): what the microphone
  // picks up then is the agent's voice, never the user's turn.
  const voicing =
    (speak.state.kind === "ready" || speak.state.kind === "ending") &&
    (speak.state.now !== null || speak.state.waiting.length > 0);
  const [echoTail, setEchoTail] = useState(false);
  const [wasVoicing, setWasVoicing] = useState(voicing);
  if (wasVoicing !== voicing) {
    setWasVoicing(voicing);
    if (!voicing) setEchoTail(true);
  }
  useEffect(() => {
    if (!echoTail) return;
    const timer = setTimeout(() => setEchoTail(false), ECHO_TAIL_MS);
    return () => clearTimeout(timer);
  }, [echoTail]);
  const sentAtRef = useRef<number | null>(null);
  const firstTokenLoggedRef = useRef(false);
  const listening = useVoiceListening({
    on,
    deaf: voicing || echoTail,
    onTurn(turn) {
      const now = performance.now();
      sentAtRef.current = now;
      firstTokenLoggedRef.current = false;
      clientLog(
        LOG,
        `${conversationId} turn sent ${Math.round(now - turn.voiceEndedAt)} ms after the voice was last heard (${turn.text.length} chars)`,
      );
      onTurn(turn, voice);
    },
  });

  const setup = combineSetup(voiceSetup.setup, listening.setup);
  const install = (): void => {
    if (voiceSetup.setup.kind !== "ready") voiceSetup.install();
    if (listening.setup.kind !== "ready") listening.install();
  };
  const ready = setup.kind === "ready";

  const begin = (): void => {
    if (!ready) return;
    speak.start();
    listening.begin();
  };

  // Ready once the voice is set up (or again after a voice switch): the press
  // that turned voice mode on may have come before the download finished.
  // Sticky activation lets the page play by then. A voice just picked here
  // introduces itself, so the pick is heard at once.
  const introRef = useRef<string | null>(null);
  useEffect(() => {
    if (!(on && ready && speak.state.kind === "idle")) return;
    speakRef.current.start();
    if (introRef.current === voice.id) {
      introRef.current = null;
      speakRef.current.say(`Hi, I'm ${voice.label}.`);
    }
  }, [on, ready, speak.state.kind, speakRef, voice]);

  // Off: silence at once, then close the session.
  useEffect(() => {
    if (on) return;
    const s = speakRef.current;
    if (!OPEN.has(s.state.kind)) return;
    s.stop();
    s.end();
  }, [on, speakRef]);

  // ── The reader ─────────────────────────────────────────────────────────
  const value = feed.kind === "ready" ? feed.value : undefined;
  const readerRef = useRef<ReaderState | null>(null);
  const readingIdRef = useLatestRef(reading?.messageId ?? null);
  const cutRef = useLatestRef(cut);
  const reads = on && open;
  useEffect(() => {
    if (!reads) {
      readerRef.current = null;
      return;
    }
    // Not known yet: the reply on screen cannot be told from a new one.
    if (value === undefined) return;
    if (readerRef.current === null) {
      readerRef.current = startReading(value);
      setReading(null);
      return;
    }
    const step = readStep(readerRef.current, value);
    readerRef.current = step.state;
    const sentAt = sentAtRef.current;
    if (
      sentAt !== null &&
      !firstTokenLoggedRef.current &&
      step.state.reading !== null &&
      step.state.reading.messageId !== readingIdRef.current
    ) {
      firstTokenLoggedRef.current = true;
      clientLog(
        LOG,
        `${conversationId} first token of the reply ${Math.round(performance.now() - sentAt)} ms after the turn was sent`,
      );
    }
    const nextReading = step.state.reading;
    if (
      nextReading !== null &&
      nextReading.messageId !== readingIdRef.current
    ) {
      // Another message is read: the ones cut before it keep their note.
      const gone = [cutRef.current, step.lost].filter(
        (t): t is LostTail => t !== null,
      );
      if (gone.length > 0) setLost((all) => [...all, ...gone]);
      setCut(null);
    } else if (step.lost) {
      // Kept as the message read while the voice says what it was handed.
      setCut(step.lost);
    }
    if (nextReading !== null) setReading(nextReading);
    if (step.lost) {
      setLostSinceSpoken(true);
      clientLog(
        LOG,
        `${conversationId} lost the tail of ${step.lost.messageId}`,
      );
    }
    if (step.say.length === 0) return;
    const next: SaidSentence[] = [];
    for (const u of step.say) {
      const id = speakRef.current.say(u.text);
      saidAtRef.current.set(id, performance.now());
      next.push({ ...u, id, fate: "queued" });
    }
    const messageId = step.state.reading?.messageId;
    // Only the message being read is kept: the transcript marks are its.
    setSaid((all) => [
      ...all.filter((s) => s.messageId === messageId),
      ...next,
    ]);
  }, [reads, value, conversationId, speakRef, readingIdRef, cutRef]);

  // ── The agent's questions ──────────────────────────────────────────────
  // Each open question said once while the voice reads: the question, then
  // its options. A spoken answer is a turn like any other.
  const saidQuestionsRef = useRef(new Set<string>());
  useEffect(() => {
    if (!reads || questions === null) return;
    for (const q of questions) {
      if (saidQuestionsRef.current.has(q.toolUseId)) continue;
      saidQuestionsRef.current.add(q.toolUseId);
      for (const sentence of questionSentences(q.questions)) {
        const id = speakRef.current.say(sentence);
        saidAtRef.current.set(id, performance.now());
      }
      clientLog(LOG, `${conversationId} said the question ${q.toolUseId}`);
    }
  }, [reads, questions, conversationId, speakRef]);

  // Leaving voice mode forgets what was read (adjusted while rendering, the
  // render that sees `on` turn false).
  const [wasOn, setWasOn] = useState(on);
  if (wasOn !== on) {
    setWasOn(on);
    if (!on) {
      setSaid([]);
      setReading(null);
      setCut(null);
      setLost([]);
      setLostSinceSpoken(false);
    }
  }

  /** Silence what plays and drop what waits: none of it will be heard. */
  const dropQueued = (): void => {
    const stopped = speak.stop();
    const gone = new Set([
      ...(stopped.cut ? [stopped.cut.id] : []),
      ...stopped.dropped.map((s) => s.id),
    ]);
    setSaid((all) =>
      all.map((s) => (gone.has(s.id) ? { ...s, fate: "dropped" } : s)),
    );
  };

  const dropQueuedRef = useLatestRef(dropQueued);

  // The voice changed (picked here, in Settings or in another tab): a new
  // session in the new voice — the start effect opens it once this one has
  // closed, and its reader starts afresh.
  const sessionVoiceRef = useRef(voiceId);
  useEffect(() => {
    if (sessionVoiceRef.current === voiceId) return;
    sessionVoiceRef.current = voiceId;
    const s = speakRef.current;
    if (!OPEN.has(s.state.kind)) return;
    dropQueuedRef.current();
    s.end();
  }, [voiceId, speakRef, dropQueuedRef]);

  const pickVoice = (id: string): void => {
    if (id === voiceId || preferred.kind !== "ready") return;
    introRef.current = id;
    preferred.pick(id);
  };

  // ── The transcript's marks ─────────────────────────────────────────────
  const now = speak.state.kind === "ready" ? speak.state.now : null;
  const marks = useMemo(
    () => readingMarks(reading, cut, said, now),
    [reading, cut, said, now],
  );
  useEffect(() => {
    if (marks) setReadAloud(conversationId, marks.messageId, marks.marks);
  }, [conversationId, marks]);
  // Cleared when the message read moves on or is heard whole — not between
  // two marks of the same message, which would draw it whole for a frame.
  const markedId = marks?.messageId ?? null;
  useEffect(() => {
    if (markedId === null) return;
    return () => setReadAloud(conversationId, markedId, null);
  }, [conversationId, markedId]);
  useEffect(() => {
    const ids = [...new Set(lost.map((t) => t.messageId))];
    for (const id of ids) {
      setReadAloud(
        conversationId,
        id,
        lost
          .filter((t) => t.messageId === id)
          .flatMap((t) =>
            t.blocks.map((b): ReadAloudMark => ({
              text: b.text,
              heard: "",
              state: "unread",
            })),
          ),
      );
    }
    return () => {
      for (const id of ids) setReadAloud(conversationId, id, null);
    };
  }, [conversationId, lost]);

  return {
    voice,
    pickVoice,
    pace,
    pickPace: (next) => {
      if (preferredPace.kind === "ready" && next !== pace) {
        preferredPace.pick(next);
      }
    },
    setup,
    setups: { voice: voiceSetup.setup, ear: listening.setup },
    install,
    session: speak.state,
    listening,
    begin,
    lostSinceSpoken,
  };
}

/**
 * The marks of the message being read: per text block, the words heard so
 * far (sentences played, plus the share of the one playing). Null once there
 * is nothing left to hear of it — every block closed and every sentence
 * heard or dropped: it is then drawn whole.
 */
function readingMarks(
  reading: ReadingMessage | null,
  cut: LostTail | null,
  said: readonly SaidSentence[],
  now: {
    id: string;
    text: string;
    playedMs: number;
    durationMs: number | null;
    pace: number;
  } | null,
): { messageId: string; marks: readonly ReadAloudMark[] } | null {
  if (!reading) return null;
  const mine = said.filter((s) => s.messageId === reading.messageId);
  const pending = mine.some((s) => s.fate === "queued");
  const tail = cut?.messageId === reading.messageId ? cut : null;
  // Cut, and nothing of it left to hear: its rest is told, not drawn faint.
  if (tail && !pending) {
    return {
      messageId: reading.messageId,
      marks: tail.blocks.map((b): ReadAloudMark => ({
        text: b.text,
        heard: "",
        state: "unread",
      })),
    };
  }
  const open = !tail && reading.blocks.some((b) => !b.closed);
  if (!pending && !open) return null;
  const marks = reading.blocks.map((block): ReadAloudMark => {
    const words: string[] = [];
    for (const s of mine) {
      if (s.block !== block.index) continue;
      if (s.fate === "heard") words.push(s.text);
      else if (now && s.id === now.id) words.push(spokenPart(now));
    }
    return { text: block.text, heard: words.join(" "), state: "reading" };
  });
  return { messageId: reading.messageId, marks };
}

/** Speaking rate used while a sentence's length is not known yet (ms per character, at pace 1). */
const MS_PER_CHAR = 65;

/** The words of the playing sentence heard so far, by the share of it played. */
export function spokenPart(now: {
  text: string;
  playedMs: number;
  durationMs: number | null;
  pace: number;
}): string {
  // Both heard time: at a pace, the estimate shrinks as the audio does.
  const total = now.durationMs ?? (now.text.length * MS_PER_CHAR) / now.pace;
  const share = total > 0 ? Math.min(1, now.playedMs / total) : 0;
  const words = now.text.split(/\s+/).filter(Boolean);
  return words.slice(0, Math.round(words.length * share)).join(" ");
}

/** The setup voice mode waits on: the first of the two engines not ready. */
function combineSetup(voice: SpeechSetup, ear: SpeechSetup): SpeechSetup {
  const order: SpeechSetup["kind"][] = [
    "failed",
    "unavailable",
    "installing",
    "absent",
    "loading",
  ];
  for (const kind of order) {
    if (voice.kind === kind) return voice;
    if (ear.kind === kind) return ear;
  }
  return voice;
}
