/**
 * Plays speech faster or slower at the same pitch: WSOLA (waveform-similarity
 * overlap-add, Verhelst & Roelands 1993), streaming. Output is cut in Hann
 * windows half a window apart; each window's input is read `pace` times
 * further on than the last, nudged by up to {@link TOLERANCE_S} to where the
 * input looks most like the natural continuation of the window before — so
 * the pitch periods line up and nothing is resampled. Speech holds up well
 * to about 1.5× either way; past that, syllables start to blur.
 *
 * `push` frames as they come, `flush` at the end of the utterance: what they
 * return, in order, is the whole utterance at `pace`, its length
 * `round(input / pace)`. At pace 1 it passes the input through untouched.
 */
export class TimeStretcher {
  private readonly windowLen: number;
  private readonly hop: number;
  private readonly tolerance: number;
  private readonly window: Float32Array;
  /** Input not needed any more is dropped: `input[0]` is sample `base`. */
  private input: Float32Array<ArrayBuffer> = new Float32Array(0);
  private base = 0;
  private received = 0;
  /** The overlap-add accumulator: output samples `emitted…emitted+windowLen`. */
  private readonly acc: Float32Array;
  private emitted = 0;
  /** Windows placed so far. */
  private k = 0;
  /** Where the last window was read from (absolute input index). */
  private prev = 0;
  private flushed = false;

  constructor(
    readonly pace: number,
    sampleRate: number,
  ) {
    // Within this range a window's hop of input never outruns the
    // tolerance search, and the output length holds (`flush`).
    if (!(pace >= MIN_PACE && pace <= MAX_PACE)) {
      throw new Error(
        `TimeStretcher: pace ${pace} is outside ${MIN_PACE}–${MAX_PACE}`,
      );
    }
    // Even, so half a window is a whole hop.
    this.windowLen = 2 * Math.round((WINDOW_S * sampleRate) / 2);
    this.hop = this.windowLen / 2;
    this.tolerance = Math.round(TOLERANCE_S * sampleRate);
    this.window = new Float32Array(this.windowLen);
    // Periodic Hann: two half-overlapping windows sum to exactly 1.
    for (let n = 0; n < this.windowLen; n++) {
      this.window[n] = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / this.windowLen);
    }
    this.acc = new Float32Array(this.windowLen);
  }

  /** The next samples of the utterance; returns the output they complete. */
  push(samples: Float32Array): Float32Array<ArrayBuffer> {
    if (this.flushed) throw new Error("TimeStretcher: push after flush");
    this.received += samples.length;
    if (this.pace === 1) return Float32Array.from(samples);
    const grown = new Float32Array(this.input.length + samples.length);
    grown.set(this.input);
    grown.set(samples, this.input.length);
    this.input = grown;
    const out: Float32Array[] = [];
    while (this.available(this.k)) out.push(this.step());
    this.trim();
    return concat(out);
  }

  /** The utterance ended: the rest of its output. */
  flush(): Float32Array<ArrayBuffer> {
    if (this.flushed) throw new Error("TimeStretcher: flushed twice");
    this.flushed = true;
    if (this.pace === 1) return new Float32Array(0);
    const total = Math.round(this.received / this.pace);
    const out: Float32Array[] = [];
    // Past the end the input reads as silence.
    while (this.emitted < total) out.push(this.step());
    const all = concat(out);
    const over = this.emitted - total;
    return over > 0 ? all.slice(0, all.length - over) : all;
  }

  /** The input window `k` needs has arrived. */
  private available(k: number): boolean {
    const nominal = Math.round(k * this.hop * this.pace);
    const need =
      Math.max(nominal + this.tolerance, this.prev + this.hop) + this.windowLen;
    return need <= this.received;
  }

  /** Places window `k`; returns the hop of output it completes. */
  private step(): Float32Array<ArrayBuffer> {
    const nominal = Math.round(this.k * this.hop * this.pace);
    const at = this.k === 0 ? 0 : this.bestStart(nominal);
    for (let n = 0; n < this.windowLen; n++) {
      this.acc[n]! += this.window[n]! * this.sample(at + n);
    }
    const done = this.acc.slice(0, this.hop);
    this.acc.copyWithin(0, this.hop);
    this.acc.fill(0, this.windowLen - this.hop);
    this.emitted += this.hop;
    this.prev = at;
    this.k++;
    return done;
  }

  /**
   * The start within `nominal ± tolerance` whose window best matches the
   * natural continuation of the last one: a coarse search on every other
   * sample and offset, then the neighbours of the best.
   */
  private bestStart(nominal: number): number {
    const template = this.prev + this.hop;
    const lo = Math.max(0, nominal - this.tolerance);
    const hi = nominal + this.tolerance;
    let best = lo;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (let s = lo; s <= hi; s += 2) {
      const score = this.correlation(template, s, 2);
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    const coarse = best;
    bestScore = Number.NEGATIVE_INFINITY;
    for (let s = Math.max(lo, coarse - 1); s <= Math.min(hi, coarse + 1); s++) {
      const score = this.correlation(template, s, 1);
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best;
  }

  private correlation(a: number, b: number, step: number): number {
    let sum = 0;
    for (let n = 0; n < this.windowLen; n += step) {
      sum += this.sample(a + n) * this.sample(b + n);
    }
    return sum;
  }

  private sample(i: number): number {
    const j = i - this.base;
    if (j < 0) {
      throw new Error(`TimeStretcher: sample ${i} was already dropped`);
    }
    // Past what has arrived only while flushing: the end reads as silence.
    return j < this.input.length ? this.input[j]! : 0;
  }

  /** Drops input no later window can read. */
  private trim(): void {
    const nominal = Math.round(this.k * this.hop * this.pace);
    const keepFrom = Math.min(nominal - this.tolerance, this.prev + this.hop);
    const drop = keepFrom - this.base;
    if (drop <= 0) return;
    this.input = this.input.slice(drop);
    this.base += drop;
  }
}

const MIN_PACE = 0.5;
const MAX_PACE = 2;
/** One window: 21 ms, a few pitch periods of any voice. */
const WINDOW_S = 0.021;
/** How far a window may move to line up with the last: a 100 Hz period. */
const TOLERANCE_S = 0.005;

function concat(parts: Float32Array[]): Float32Array<ArrayBuffer> {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
