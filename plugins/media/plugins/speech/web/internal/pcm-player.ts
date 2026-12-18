import type { AudioGraphContext } from "@plugins/primitives/plugins/dom/plugins/audio-context/web";
import { TimeStretcher } from "./time-stretch";

/**
 * Plays utterances of streamed PCM as they arrive, one after another, and
 * says which one is playing and how far. Each frame is scheduled on the
 * context's clock right behind the one before (sample-exact, gapless), so no
 * worklet and no timer drives playback.
 *
 * - **Pause**: the silence after an utterance is the player's, by how it
 *   ends ({@link PlayerOptions.pauseMs}: a clause runs on sooner than a
 *   sentence). The voice's own trailing silence is dropped by the host, and
 *   it does not reliably pause at a full stop (stage 0).
 * - **Pace** ({@link PcmPlayer.setPace}): speech is played `pace` times
 *   faster, its pitch kept (`TimeStretcher`), and the pauses divided alike.
 *   An utterance keeps the pace it started being heard at; a change re-paces
 *   every utterance not heard yet, so it is heard from the next one on.
 *   Every duration the player reports is heard time, at the pace played.
 * - **Stall**: an utterance starts once it has {@link PlayerOptions.prebufferMs}
 *   buffered (or is complete). If it runs dry mid-way (the voice generates
 *   slower than real time: a starved CPU), it waits until it has twice as
 *   much buffered as the last time before playing on, so a slow voice
 *   stutters less with each stall; and once dry for
 *   {@link PlayerOptions.stallMs} with audio still owed, `stalled` turns true
 *   — silence that is a stall, shown as one.
 * - **Duck**: the voice turned down (not stopped) while someone may be
 *   talking over it — undone as soon as they were not.
 * - **Stop** silences at once and says what was heard.
 */
export interface PlayerOptions {
  sampleRate: number;
  /** Silence after an utterance, by how it ends (at pace 1). */
  pauseMs: Readonly<Record<UtteranceBreak, number>>;
  /** The pace to play at until {@link PcmPlayer.setPace}. */
  pace: number;
  /** Audio an utterance holds before it starts playing. */
  prebufferMs: number;
  /** Dry for this long with audio still owed: stalled. */
  stallMs: number;
  /** Something a snapshot reads changed. */
  onChange: () => void;
  /**
   * An utterance's first frame is scheduled: it is heard in `inMs` (the
   * pause after the one before it, or a few ms). Once per utterance, even
   * when a pace change schedules it again.
   */
  onStarted: (id: string, inMs: number) => void;
  /** An utterance played to its end. */
  onPlayed: (id: string) => void;
}

/** How an utterance ends: a clause runs on after a breath, a sentence after a pause. */
export type UtteranceBreak = "clause" | "sentence";

export const PLAYER_DEFAULTS = {
  // Measured 2026-12-18 with the host's trailing silence dropped: the voice
  // leaves ~130 ms of its own before each sentence, so these give ~250 ms
  // after a clause and ~530 ms between sentences (it was ~1.05 s, both).
  pauseMs: { clause: 120, sentence: 400 },
  prebufferMs: 160,
  stallMs: 300,
} as const;

/** Rebuffering after a stall never waits for more than this. */
const MAX_REBUFFER_MS = 2_000;
/** A frame is never scheduled closer to now than this (the context's render quantum and some). */
const LEAD_S = 0.02;

/** The utterance playing now. */
export interface PlayerNow {
  id: string;
  /** How much of it was heard, as of its last finished frame (at the pace it plays). */
  playedMs: number;
  /** Its whole length as heard, once the voice has made all of it. */
  durationMs: number | null;
  /** The pace it plays at. */
  pace: number;
}

export interface PlayerSnapshot {
  now: PlayerNow | null;
  /** Ids said and not started playing, in order. */
  waiting: readonly string[];
  stalled: boolean;
}

/** What a stop cut. */
export interface PlayerStopped {
  /** The utterance that was playing, and how much of it was heard. */
  cut: { id: string; playedMs: number } | null;
  /** The utterances that never played, in order. */
  dropped: readonly string[];
}

export type PlayerContext = Pick<
  AudioGraphContext,
  | "currentTime"
  | "createBuffer"
  | "createBufferSource"
  | "createGain"
  | "destination"
>;

/** The voice's gain while ducked (−14 dB): still heard, clearly lower. */
export const DUCKED_GAIN = 0.2;
/** How fast a duck moves the gain (time constant, s): fast, without a click. */
const DUCK_TIME_S = 0.03;

interface Scheduled {
  source: AudioBufferSourceNode;
  /** Context time it starts at. */
  start: number;
  ms: number;
}

interface Utterance {
  id: string;
  brk: UtteranceBreak;
  /** Every frame the voice made of it, as made (a pace change replays them). */
  frames: Float32Array<ArrayBuffer>[];
  /** Frames not fed to the stretcher yet, and their length (as made). */
  pending: Float32Array<ArrayBuffer>[];
  pendingMs: number;
  /** Set once it is first scheduled: it plays at this one's pace. */
  stretcher: TimeStretcher | null;
  /** The stretcher was flushed: everything of it is scheduled. */
  flushed: boolean;
  /** What it was first scheduled behind (restored if it is re-paced). */
  behind: Tail | null;
  /** `onStarted` was called. */
  announced: boolean;
  scheduled: Scheduled[];
  /** Heard ms, of frames that ended. */
  playedMs: number;
  /** Heard ms scheduled so far. */
  outMs: number;
  /** Made ms (at pace 1). */
  madeMs: number;
  /** The voice made all of it. */
  complete: boolean;
  /** Buffered audio (as made) it needs before it (re)starts. */
  needMs: number;
}

/** What the next utterance is scheduled behind. */
interface Tail {
  /** Context time the last scheduled audio ends at (or a stop happened). */
  end: number;
  /**
   * How the utterance it ends ended: the pause owed after it. `null`: a
   * stop — no sentence ended, so nothing is owed: what is said next starts
   * as from silence (a reader moving the voice to another sentence waits for
   * that sentence's audio, never for a pause after a sentence nobody
   * finished).
   */
  brk: UtteranceBreak | null;
}

function started(u: Utterance): boolean {
  return u.scheduled.length > 0 || u.playedMs > 0;
}

function isEmpty(u: Utterance): boolean {
  return u.complete && u.madeMs === 0;
}

function done(u: Utterance): boolean {
  return u.complete && u.pending.length === 0 && (u.flushed || isEmpty(u));
}

export class PcmPlayer {
  private readonly queue: Utterance[] = [];
  private tail: Tail = { end: Number.NEGATIVE_INFINITY, brk: "sentence" };
  private pace: number;
  private stalled = false;
  private stallTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;
  private ducked = false;
  /** Every frame plays through it: the voice's level, for `duck`. */
  private readonly out: GainNode;

  constructor(
    private readonly ctx: PlayerContext,
    private readonly opts: PlayerOptions,
  ) {
    this.pace = opts.pace;
    this.out = ctx.createGain();
    this.out.connect(ctx.destination);
  }

  /** Turn the voice down (`true`) or back up — what plays and what will. */
  duck(on: boolean): void {
    if (this.ducked === on || this.closed) return;
    this.ducked = on;
    this.out.gain.setTargetAtTime(
      on ? DUCKED_GAIN : 1,
      this.ctx.currentTime,
      DUCK_TIME_S,
    );
  }

  get isDucked(): boolean {
    return this.ducked;
  }

  /**
   * `id` was said: it plays after every utterance said before it, and
   * `brk` (how it ends) sets the pause after it.
   */
  expect(id: string, brk: UtteranceBreak): void {
    this.queue.push({
      id,
      brk,
      frames: [],
      pending: [],
      pendingMs: 0,
      stretcher: null,
      flushed: false,
      behind: null,
      announced: false,
      scheduled: [],
      playedMs: 0,
      outMs: 0,
      madeMs: 0,
      complete: false,
      needMs: this.opts.prebufferMs,
    });
    this.settle();
  }

  /**
   * Plays at `pace` from the next utterance on: the one being heard keeps
   * its pace; every one after it — scheduled or not — is played again from
   * its frames at the new one.
   */
  setPace(pace: number): void {
    if (pace === this.pace) return;
    this.pace = pace;
    const now = this.ctx.currentTime;
    let restored: Tail | null = null;
    for (const u of this.queue) {
      const heard =
        u.playedMs > 0 || u.scheduled.some((s) => s.start <= now + LEAD_S / 2);
      if (heard || u.stretcher === null) continue;
      for (const s of u.scheduled) this.silence(s.source);
      restored ??= u.behind;
      u.scheduled = [];
      u.stretcher = null;
      u.flushed = false;
      u.behind = null;
      u.outMs = 0;
      u.pending = [...u.frames];
      u.pendingMs = u.madeMs;
    }
    if (restored) this.tail = restored;
    this.pump();
    this.opts.onChange();
  }

  /** A frame of `id`'s audio (s16le samples). */
  push(id: string, pcm: Int16Array): void {
    const u = this.find(id);
    if (u.complete) throw new Error(`PcmPlayer: audio for ${id} after its end`);
    const samples = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) samples[i] = (pcm[i] ?? 0) / 32768;
    const ms = (samples.length / this.opts.sampleRate) * 1000;
    u.frames.push(samples);
    u.pending.push(samples);
    u.pendingMs += ms;
    u.madeMs += ms;
    this.pump();
  }

  /** The voice made all of `id`. */
  end(id: string): void {
    this.find(id).complete = true;
    this.pump();
  }

  snapshot(): PlayerSnapshot {
    const head = this.queue[0];
    const playing = head && started(head) ? head : null;
    return {
      now: playing && {
        id: playing.id,
        playedMs: playing.playedMs,
        durationMs: playing.flushed ? playing.outMs : null,
        pace: playing.stretcher?.pace ?? this.pace,
      },
      waiting: this.queue.filter((u) => u !== playing).map((u) => u.id),
      stalled: this.stalled,
    };
  }

  /**
   * The voice lost what it was making (its session ended under it): every
   * utterance it had not wholly made forgets the audio it got, to be made
   * again from its start by another session — answered in order (the voice
   * makes them in order, so they follow every wholly made one). One being
   * heard is silenced now and heard again from its start; wholly made ones
   * play on untouched.
   */
  remake(): string[] {
    const again: string[] = [];
    let restored: Tail | null = null;
    for (const u of this.queue) {
      if (u.complete) continue;
      again.push(u.id);
      for (const s of u.scheduled) this.silence(s.source);
      // The first one scheduled: what comes next is scheduled behind what it
      // was (as a pace change does).
      restored ??= u.behind;
      u.frames = [];
      u.pending = [];
      u.pendingMs = 0;
      u.stretcher = null;
      u.flushed = false;
      u.behind = null;
      u.scheduled = [];
      u.playedMs = 0;
      u.outMs = 0;
      u.madeMs = 0;
      u.needMs = this.opts.prebufferMs;
    }
    if (restored) this.tail = restored;
    this.settle();
    this.opts.onChange();
    return again;
  }

  /** Silence now: every scheduled frame stopped, every utterance dropped. */
  stop(): PlayerStopped {
    const now = this.ctx.currentTime;
    let cut: PlayerStopped["cut"] = null;
    const dropped: string[] = [];
    for (const u of this.queue.splice(0)) {
      const heard =
        u.playedMs +
        u.scheduled.reduce(
          (sum, s) => sum + Math.min(s.ms, Math.max(0, (now - s.start) * 1000)),
          0,
        );
      for (const s of u.scheduled) this.silence(s.source);
      if (cut === null && heard > 0) cut = { id: u.id, playedMs: heard };
      else dropped.push(u.id);
    }
    this.tail = { end: now, brk: null };
    this.setStalled(false);
    // The next sentence is heard at full level.
    this.duck(false);
    this.opts.onChange();
    return { cut, dropped };
  }

  close(): void {
    this.stop();
    this.closed = true;
    this.out.disconnect();
  }

  /** Whether everything said has played. */
  get idle(): boolean {
    return this.queue.length === 0;
  }

  private find(id: string): Utterance {
    const u = this.queue.find((x) => x.id === id);
    if (!u) throw new Error(`PcmPlayer: no utterance ${id}`);
    return u;
  }

  /** Schedules what can play: the head utterance, then the next ones once a head is fully scheduled. */
  private pump(): void {
    if (this.closed) return;
    // An utterance the voice made no audio for has nothing to play.
    for (
      let head = this.queue[0];
      head && isEmpty(head);
      head = this.queue[0]
    ) {
      this.queue.shift();
      this.opts.onPlayed(head.id);
    }
    // Over a copy: scheduling an utterance can finish it (splice it out).
    for (const u of [...this.queue]) {
      if (isEmpty(u)) continue;
      const owed = u.pending.length > 0 || (u.complete && !u.flushed);
      const playingOn = u.scheduled.length > 0;
      if (owed && (u.complete || playingOn || u.pendingMs >= u.needMs)) {
        this.schedule(u);
      }
      // A later utterance waits for this one to be wholly scheduled.
      if (!done(u)) break;
    }
    this.settle();
  }

  private schedule(u: Utterance): void {
    const now = this.ctx.currentTime;
    const first = u.stretcher === null;
    let at: number;
    if (first) {
      // Behind the utterance before it, after its pause.
      const pauseS =
        this.tail.brk === null
          ? 0
          : this.opts.pauseMs[this.tail.brk] / 1000 / this.pace;
      at = Math.max(this.tail.end + pauseS, now + LEAD_S);
      u.behind = this.tail;
      u.stretcher = new TimeStretcher(this.pace, this.opts.sampleRate);
    } else if (u.scheduled.length === 0 && this.tail.end < now + LEAD_S / 2) {
      // Ran dry mid-utterance: resume now.
      at = now + LEAD_S;
    } else {
      at = this.tail.end;
    }
    const stretcher = u.stretcher!;
    const out = u.pending.splice(0).map((frame) => stretcher.push(frame));
    u.pendingMs = 0;
    if (u.complete) {
      out.push(stretcher.flush());
      u.flushed = true;
    }
    if (first && !u.announced) {
      u.announced = true;
      this.opts.onStarted(u.id, Math.max(0, (at - now) * 1000));
    }
    for (const samples of out) {
      if (samples.length === 0) continue;
      const buffer = this.ctx.createBuffer(
        1,
        samples.length,
        this.opts.sampleRate,
      );
      buffer.copyToChannel(samples, 0);
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.out);
      const ms = (samples.length / this.opts.sampleRate) * 1000;
      const entry: Scheduled = { source, start: at, ms };
      source.onended = () => this.ended(u, entry);
      source.start(at);
      u.scheduled.push(entry);
      u.outMs += ms;
      at += ms / 1000;
    }
    this.tail = { end: at, brk: u.brk };
    if (u.flushed && u.scheduled.length === 0) this.finish(u);
    this.setStalled(false);
    this.opts.onChange();
  }

  /** Everything of `u` was heard. */
  private finish(u: Utterance): void {
    this.queue.splice(this.queue.indexOf(u), 1);
    this.opts.onPlayed(u.id);
  }

  private ended(u: Utterance, entry: Scheduled): void {
    const i = u.scheduled.indexOf(entry);
    // Stopped: the utterance was dropped and the frame silenced.
    if (i < 0 || this.closed) return;
    u.scheduled.splice(i, 1);
    u.playedMs += entry.ms;
    if (done(u) && u.scheduled.length === 0) {
      this.finish(u);
    } else if (u.scheduled.length === 0) {
      // Dry mid-utterance: wait for more next time.
      u.needMs = Math.min(
        MAX_REBUFFER_MS,
        Math.max(u.needMs * 2, this.opts.prebufferMs),
      );
    }
    this.pump();
    this.opts.onChange();
  }

  /** Arms or clears the stall timer from where playback stands. */
  private settle(): void {
    const scheduledAhead = this.queue.some((u) => u.scheduled.length > 0);
    const owed = this.queue.length > 0;
    if (scheduledAhead || !owed) {
      this.clearStallTimer();
      if (!owed) this.setStalled(false);
      return;
    }
    if (this.stallTimer !== null || this.stalled) return;
    this.stallTimer = setTimeout(() => {
      this.stallTimer = null;
      this.setStalled(true);
      this.opts.onChange();
    }, this.opts.stallMs);
  }

  private clearStallTimer(): void {
    if (this.stallTimer === null) return;
    clearTimeout(this.stallTimer);
    this.stallTimer = null;
  }

  private setStalled(stalled: boolean): void {
    if (!stalled) this.clearStallTimer();
    this.stalled = stalled;
  }

  private silence(source: AudioBufferSourceNode): void {
    source.onended = null;
    source.stop();
    source.disconnect();
  }
}
