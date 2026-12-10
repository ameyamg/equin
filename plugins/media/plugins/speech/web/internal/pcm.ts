/**
 * Microphone samples (Float32 at the audio context's rate) → the speech wire's
 * 16 kHz signed 16-bit PCM. Stateful across frames, so a stream cut into
 * frames resamples exactly as the whole would: output sample n averages input
 * samples [floor(n·step), floor((n+1)·step)) of the whole stream (a box
 * filter — enough against aliasing for speech at these ratios). Positions are
 * computed from n, never accumulated, so no rounding drifts between cuts.
 */
export class PcmEncoder {
  /** Input samples per output sample. */
  private readonly step: number;
  /** The next output sample's index in the whole stream. */
  private next = 0;
  /** Input samples not yet consumed by a whole window. */
  private carry: Float32Array = new Float32Array(0);
  /** The whole-stream index of `carry[0]`. */
  private carryStart = 0;

  constructor(inRate: number, outRate: number) {
    if (inRate < outRate) {
      throw new Error(
        `PcmEncoder: input rate ${inRate} is below the output rate ${outRate}`,
      );
    }
    this.step = inRate / outRate;
  }

  encode(frame: Float32Array): Int16Array {
    const input = new Float32Array(this.carry.length + frame.length);
    input.set(this.carry, 0);
    input.set(frame, this.carry.length);
    const end = this.carryStart + input.length;
    const out: number[] = [];
    for (;;) {
      const from = Math.floor(this.next * this.step);
      const to = Math.floor((this.next + 1) * this.step);
      if (to > end) break;
      let sum = 0;
      for (let i = from; i < to; i++) sum += input[i - this.carryStart] ?? 0;
      out.push(toInt16(sum / Math.max(1, to - from)));
      this.next++;
    }
    const keepFrom = Math.floor(this.next * this.step);
    this.carry = input.slice(keepFrom - this.carryStart);
    this.carryStart = keepFrom;
    return Int16Array.from(out);
  }
}

function toInt16(sample: number): number {
  const clamped = Math.max(-1, Math.min(1, sample));
  return Math.round(clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff);
}
