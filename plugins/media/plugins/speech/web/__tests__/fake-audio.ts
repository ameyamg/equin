/**
 * A fake audio clock for the player: buffer sources record when they were
 * started, `advance(ms)` moves the clock and ends every source whose audio is
 * over, in time order.
 */
export class FakeSource {
  buffer: { length: number; sampleRate: number } | null = null;
  onended: (() => void) | null = null;
  startAt: number | null = null;
  stopped = false;
  constructor(private readonly ctx: FakeAudio) {}
  connect(): void {}
  disconnect(): void {}
  start(when: number): void {
    this.startAt = when;
    this.ctx.live.push(this);
  }
  stop(): void {
    this.stopped = true;
    this.ctx.live = this.ctx.live.filter((s) => s !== this);
  }
  get endAt(): number {
    if (this.startAt === null || !this.buffer) return Infinity;
    return this.startAt + this.buffer.length / this.buffer.sampleRate;
  }
}

export class FakeGain {
  readonly gain = {
    value: 1,
    setTargetAtTime: (v: number) => {
      this.gain.value = v;
    },
  };
  connect(): void {}
  disconnect(): void {}
}

export class FakeAudio {
  currentTime = 0;
  readonly destination = {};
  live: FakeSource[] = [];
  readonly all: FakeSource[] = [];
  constructor(readonly sampleRate: number) {}
  createBuffer(_channels: number, length: number, sampleRate: number) {
    return { length, sampleRate, copyToChannel() {} };
  }
  /** The gain every source plays through; `gain` records its last target. */
  readonly gains: FakeGain[] = [];
  createGain(): FakeGain {
    const g = new FakeGain();
    this.gains.push(g);
    return g;
  }
  createBufferSource(): FakeSource {
    const s = new FakeSource(this);
    this.all.push(s);
    return s;
  }
  /** Moves the clock by `ms`, ending sources as their audio runs out. */
  advance(ms: number): void {
    const until = this.currentTime + ms / 1000;
    for (;;) {
      const next = [...this.live].sort((a, b) => a.endAt - b.endAt)[0];
      if (!next || next.endAt > until + 1e-9) break;
      this.currentTime = next.endAt;
      this.live = this.live.filter((s) => s !== next);
      next.onended?.();
    }
    this.currentTime = until;
  }
}

/** `ms` of s16 samples at `rate`. */
export function frame(ms: number, rate: number): Int16Array {
  return new Int16Array(Math.round((ms / 1000) * rate)).fill(1000);
}
