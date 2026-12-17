import type { AudioGraphContext } from "@plugins/primitives/plugins/dom/plugins/audio-context/web";

/**
 * Plays utterances of streamed PCM as they arrive, one after another, and
 * says which one is playing and how far. Each frame is scheduled on the
 * context's clock right behind the one before (sample-exact, gapless), so no
 * worklet and no timer drives playback.
 *
 * - **Gap**: a short silence ({@link PlayerOptions.gapMs}) between two
 *   utterances — the voice does not reliably pause at a full stop (stage 0),
 *   so the pause between sentences is the player's.
 * - **Stall**: an utterance starts once it has {@link PlayerOptions.prebufferMs}
 *   buffered (or is complete). If it runs dry mid-way (the voice generates
 *   slower than real time: a starved CPU), it waits until it has twice as
 *   much buffered as the last time before playing on, so a slow voice
 *   stutters less with each stall; and once dry for
 *   {@link PlayerOptions.stallMs} with audio still owed, `stalled` turns true
 *   — silence that is a stall, shown as one.
 * - **Stop** silences at once and says what was heard.
 */
export interface PlayerOptions {
  sampleRate: number;
  /** Silence between two utterances. */
  gapMs: number;
  /** Audio an utterance holds before it starts playing. */
  prebufferMs: number;
  /** Dry for this long with audio still owed: stalled. */
  stallMs: number;
  /** Something a snapshot reads changed. */
  onChange: () => void;
  /**
   * An utterance's first frame is scheduled: it is heard in `inMs` (the
   * gap after the one before it, or a few ms).
   */
  onStarted: (id: string, inMs: number) => void;
  /** An utterance played to its end. */
  onPlayed: (id: string) => void;
}

export const PLAYER_DEFAULTS = {
  gapMs: 250,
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
  /** How much of it was heard, as of its last finished frame. */
  playedMs: number;
  /** Its whole length, once the voice has made all of it. */
  durationMs: number | null;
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
  "currentTime" | "createBuffer" | "createBufferSource" | "destination"
>;

interface Scheduled {
  source: AudioBufferSourceNode;
  /** Context time it starts at. */
  start: number;
  ms: number;
}

interface Utterance {
  id: string;
  /** Frames received and not scheduled yet. */
  pending: Float32Array<ArrayBuffer>[];
  pendingMs: number;
  scheduled: Scheduled[];
  playedMs: number;
  totalMs: number;
  /** The voice made all of it. */
  complete: boolean;
  /** Buffered audio it needs before it (re)starts. */
  needMs: number;
}

function started(u: Utterance): boolean {
  return u.scheduled.length > 0 || u.playedMs > 0;
}

function isEmpty(u: Utterance): boolean {
  return u.complete && u.totalMs === 0;
}

export class PcmPlayer {
  private readonly queue: Utterance[] = [];
  /** Context time the last scheduled frame ends at (or a stop happened). */
  private cursor = Number.NEGATIVE_INFINITY;
  private stalled = false;
  private stallTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;

  constructor(
    private readonly ctx: PlayerContext,
    private readonly opts: PlayerOptions,
  ) {}

  /** `id` was said: it plays after every utterance said before it. */
  expect(id: string): void {
    this.queue.push({
      id,
      pending: [],
      pendingMs: 0,
      scheduled: [],
      playedMs: 0,
      totalMs: 0,
      complete: false,
      needMs: this.opts.prebufferMs,
    });
    this.settle();
  }

  /** A frame of `id`'s audio (s16le samples). */
  push(id: string, pcm: Int16Array): void {
    const u = this.find(id);
    if (u.complete) throw new Error(`PcmPlayer: audio for ${id} after its end`);
    const samples = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) samples[i] = (pcm[i] ?? 0) / 32768;
    const ms = (samples.length / this.opts.sampleRate) * 1000;
    u.pending.push(samples);
    u.pendingMs += ms;
    u.totalMs += ms;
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
        durationMs: playing.complete ? playing.totalMs : null,
      },
      waiting: this.queue.filter((u) => u !== playing).map((u) => u.id),
      stalled: this.stalled,
    };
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
    this.cursor = now;
    this.setStalled(false);
    this.opts.onChange();
    return { cut, dropped };
  }

  close(): void {
    this.stop();
    this.closed = true;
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
    for (const u of this.queue) {
      const playingOn = u.scheduled.length > 0;
      if (
        u.pending.length > 0 &&
        (u.complete || playingOn || u.pendingMs >= u.needMs)
      ) {
        this.schedule(u);
      }
      // A later utterance waits for this one to be wholly scheduled.
      if (!u.complete || u.pending.length > 0) break;
    }
    this.settle();
  }

  private schedule(u: Utterance): void {
    const now = this.ctx.currentTime;
    const first = u.scheduled.length === 0 && u.playedMs === 0;
    let at: number;
    if (first) {
      // Behind the utterance before it, after the gap.
      at = Math.max(this.cursor + this.opts.gapMs / 1000, now + LEAD_S);
    } else if (this.cursor < now + LEAD_S / 2) {
      // Ran dry mid-utterance: resume now.
      at = now + LEAD_S;
    } else {
      at = this.cursor;
    }
    if (first) this.opts.onStarted(u.id, Math.max(0, (at - now) * 1000));
    for (const samples of u.pending.splice(0)) {
      const buffer = this.ctx.createBuffer(
        1,
        samples.length,
        this.opts.sampleRate,
      );
      buffer.copyToChannel(samples, 0);
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.ctx.destination);
      const ms = (samples.length / this.opts.sampleRate) * 1000;
      const entry: Scheduled = { source, start: at, ms };
      source.onended = () => this.ended(u, entry);
      source.start(at);
      u.scheduled.push(entry);
      at += ms / 1000;
    }
    u.pendingMs = 0;
    this.cursor = at;
    this.setStalled(false);
    this.opts.onChange();
  }

  private ended(u: Utterance, entry: Scheduled): void {
    const i = u.scheduled.indexOf(entry);
    // Stopped: the utterance was dropped and the frame silenced.
    if (i < 0 || this.closed) return;
    u.scheduled.splice(i, 1);
    u.playedMs += entry.ms;
    if (u.complete && u.scheduled.length === 0 && u.pending.length === 0) {
      this.queue.splice(this.queue.indexOf(u), 1);
      this.opts.onPlayed(u.id);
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
