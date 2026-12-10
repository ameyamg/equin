/**
 * The AudioWorklet that hands microphone samples to the page: it collects the
 * first channel into ~100 ms frames and posts each (transferred) to its port.
 * Loaded from a Blob URL (`captureWorkletUrl`), so no build step serves it.
 */
const SOURCE = `
class EquinCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = Math.round(sampleRate / 10);
    this.buf = new Float32Array(this.size);
    this.at = 0;
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    let i = 0;
    while (i < ch.length) {
      const n = Math.min(ch.length - i, this.size - this.at);
      this.buf.set(ch.subarray(i, i + n), this.at);
      this.at += n;
      i += n;
      if (this.at === this.size) {
        this.port.postMessage(this.buf, [this.buf.buffer]);
        this.buf = new Float32Array(this.size);
        this.at = 0;
      }
    }
    return true;
  }
}
registerProcessor("equin-capture", EquinCapture);
`;

export const CAPTURE_PROCESSOR = "equin-capture";

let url: string | null = null;

export function captureWorkletUrl(): string {
  url ??= URL.createObjectURL(
    new Blob([SOURCE], { type: "application/javascript" }),
  );
  return url;
}
