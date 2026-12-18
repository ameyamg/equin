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
  passReading,
  questionSentences,
  readStep,
  spokenPart,
  startReading,
  type SpokenQuestion,
  type LostTail,
  type ReaderState,
  type ReadingMessage,
  type Utterance,
} from "../../core";
import {
  useVoiceListening,
  type CutIn,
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

/** A reply the user cut in on: where, per text block, the voice was. */
interface Interrupted {
  messageId: string;
  /** The text block the voice was in, and the words of it heard. */
  block: number;
  heard: string;
  /** The reply's text blocks as the reader had them. */
  blocks: readonly { index: number; text: string }[];
}

/** A spoken turn as voice mode hands it to be sent. */
export interface SpokenTurn extends HeardTurn {
  /**
   * The words heard of the reply the user cut in on before this turn
   * (`heardUpTo`, core), or null when nothing was cut.
   */
  cut: { heard: string } | null;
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

/** The language replies are read in (the only one the catalogue speaks today). */
export const REPLY_LANGUAGE = "en";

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
  deferred = false,
  feed,
  questions,
  onTurn,
}: {
  conversationId: string;
  on: boolean;
  /** Another ear still hears the user (a conversation started by voice): see `useVoiceListening`. */
  deferred?: boolean;
  feed: VoiceFeed;
  /** The agent's open questions (null: not known yet). Each is said once. */
  questions: readonly OpenQuestion[] | null;
  /** A turn the user spoke is over: send it (with the voice it will be answered in). */
  onTurn: (turn: SpokenTurn, voice: SpeechVoice) => void;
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
  /** The reply the user last cut in on, marked "heard to here". */
  const [interrupted, setInterrupted] = useState<Interrupted | null>(null);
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
  // The microphone stays open while the voice plays: words heard over it are
  // judged (`bargeIn`), and the user's cut in. The voice counts as playing
  // while a sentence plays or waits, and while the reply read still streams
  // (the gap before its next sentence is not the end of it).
  const readingOpen =
    reading !== null &&
    interrupted?.messageId !== reading.messageId &&
    cut?.messageId !== reading.messageId &&
    reading.blocks.some((b) => !b.closed);
  const audible =
    (speak.state.kind === "ready" || speak.state.kind === "ending") &&
    (speak.state.now !== null || speak.state.waiting.length > 0);
  const voicing = audible || (open && readingOpen);
  const sentAtRef = useRef<number | null>(null);
  const firstTokenLoggedRef = useRef(false);
  /** The reply last cut in on, for the next turn's note. */
  const cutForTurnRef = useRef<{ heard: string } | null>(null);
  const saidRef = useLatestRef(said);
  const listening = useVoiceListening({
    on,
    deferred,
    voicing,
    audible,
    spoken: () => {
      const s = speakRef.current.state;
      const playing =
        s.kind === "ready" || s.kind === "ending"
          ? [...(s.now ? [s.now.text] : []), ...s.waiting.map((w) => w.text)]
          : [];
      // The echo arrives late: the last sentences heard count too.
      const heard = saidRef.current
        .filter((x) => x.fate === "heard")
        .slice(-3)
        .map((x) => x.text);
      return [...heard, ...playing];
    },
    onTurn(turn) {
      const now = performance.now();
      sentAtRef.current = now;
      firstTokenLoggedRef.current = false;
      clientLog(
        LOG,
        `${conversationId} turn sent ${Math.round(now - turn.voiceEndedAt)} ms after the voice was last heard (${turn.text.length} chars)`,
      );
      const cutBefore = cutForTurnRef.current;
      cutForTurnRef.current = null;
      onTurn({ ...turn, cut: cutBefore }, voice);
    },
    // A turn dropped (echo, no voice): the cut it followed is not carried
    // into a later, unrelated turn.
    onDropped: () => {
      cutForTurnRef.current = null;
    },
    onCut: (cutIn) => cutInRef.current(cutIn),
    onDuck: (down) => speakRef.current.duck(down),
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
      setInterrupted(null);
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

  /**
   * The user talked over the voice: silence it, never say the rest of that
   * reply, and remember how far it was heard — for the transcript's mark
   * and the next turn's note.
   */
  const cutIn = (event: CutIn): void => {
    // The sentence playing, as its length and pace stood: what was heard of
    // it is the share of it played.
    const playing =
      speak.state.kind === "ready" || speak.state.kind === "ending"
        ? speak.state.now
        : null;
    const stopped = speak.stop();
    const silencedAt = performance.now();
    clientLog(
      LOG,
      `${conversationId} cut in${event.stop ? " (stop)" : ""}: voice silenced ${Math.round(silencedAt - event.voiceAt)} ms after the user's first voiced frame — ${JSON.stringify(event.text.slice(0, 60))}`,
    );
    const gone = new Set([
      ...(stopped.cut ? [stopped.cut.id] : []),
      ...stopped.dropped.map((x) => x.id),
    ]);
    setSaid((all) =>
      all.map((x) => (gone.has(x.id) ? { ...x, fate: "dropped" } : x)),
    );
    if (readerRef.current) readerRef.current = passReading(readerRef.current);
    const message = reading;
    if (!message) {
      cutForTurnRef.current = null;
      return;
    }
    // What was heard of it: the sentences played whole, then the share of
    // the one cut.
    const mine = said.filter((x) => x.messageId === message.messageId);
    const cutSentence = stopped.cut
      ? mine.find((x) => x.id === stopped.cut!.id)
      : undefined;
    // A sentence of the reply's — a question said is not part of it.
    const partOfCut =
      stopped.cut && cutSentence
        ? spokenPart({
            text: stopped.cut.text,
            playedMs: stopped.cut.playedMs,
            durationMs:
              playing?.id === stopped.cut.id ? playing.durationMs : null,
            pace: playing?.id === stopped.cut.id ? playing.pace : 1,
          })
        : "";
    const lastHeard = [...mine].reverse().find((x) => x.fate === "heard");
    const block =
      cutSentence?.block ?? lastHeard?.block ?? message.blocks[0]?.index ?? 0;
    const heardInBlock = [
      ...mine
        .filter((x) => x.block === block && x.fate === "heard")
        .map((x) => x.text),
      ...(partOfCut ? [partOfCut] : []),
    ].join(" ");
    const heardWhole = [
      ...mine.filter((x) => x.fate === "heard").map((x) => x.text),
      ...(partOfCut ? [partOfCut] : []),
    ].join(" ");
    cutForTurnRef.current = { heard: heardWhole };
    setInterrupted({
      messageId: message.messageId,
      block,
      heard: heardInBlock,
      blocks: message.blocks.map((b) => ({ index: b.index, text: b.text })),
    });
  };
  const cutInRef = useLatestRef(cutIn);

  const pickVoice = (id: string): void => {
    if (id === voiceId || preferred.kind !== "ready") return;
    introRef.current = id;
    preferred.pick(id);
  };

  // ── The transcript's marks ─────────────────────────────────────────────
  const now = speak.state.kind === "ready" ? speak.state.now : null;
  const interruptedId = interrupted?.messageId ?? null;
  const marks = useMemo(
    () =>
      // A reply cut in on keeps its own marks (below).
      reading !== null && reading.messageId === interruptedId
        ? null
        : readingMarks(reading, cut, said, now),
    [reading, cut, said, now, interruptedId],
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
  // The reply cut in on: "heard to here", kept while voice mode is on.
  useEffect(() => {
    if (!interrupted) return;
    const { messageId, marks: cutMarks } = interruptedMarks(interrupted);
    setReadAloud(conversationId, messageId, cutMarks);
    return () => setReadAloud(conversationId, messageId, null);
  }, [conversationId, interrupted]);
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

/**
 * The marks of a reply the user cut in on: its blocks before the cut drawn
 * whole (heard), the cut block bright up to "heard to here", the rest faint.
 */
function interruptedMarks(cutIn: Interrupted): {
  messageId: string;
  marks: readonly ReadAloudMark[];
} {
  const marks = cutIn.blocks.flatMap((b): ReadAloudMark[] => {
    if (b.index < cutIn.block) return [];
    if (b.index === cutIn.block)
      return [{ text: b.text, heard: cutIn.heard, state: "cut" }];
    return [{ text: b.text, heard: "", state: "unheard" }];
  });
  return { messageId: cutIn.messageId, marks };
}

/** The setup voice mode waits on: the first of the two engines not ready. */
export function combineSetup(
  voice: SpeechSetup,
  ear: SpeechSetup,
): SpeechSetup {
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
