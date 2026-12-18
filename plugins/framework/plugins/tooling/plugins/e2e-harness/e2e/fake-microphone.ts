import { readFile } from "node:fs/promises";
import type { BrowserContext, Page } from "playwright";

/**
 * What a session's `getUserMedia({ audio })` hears (`BrowserOptions.microphone`):
 * - `"scripted"` — silence, until the script says the user speaks
 *   ({@link fakeMicSpeaks}: a quiet 440 Hz tone while on), for a script that
 *   stubs the speech engine and only needs the voice's timing;
 * - `{ wav }` — a WAV file played once from the moment the page first asks
 *   for the microphone, then silence; a later capture of the same page hears
 *   it from where it is then, as a second capture of a real microphone does.
 */
export type FakeMicrophone = "scripted" | { wav: string };

/** The page global a `"scripted"` microphone listens on. */
const SPEAK_GLOBAL = "__equinFakeMicSpeaks";

/** A `"scripted"` microphone's voice, on or off, in every capture the page holds. */
export async function fakeMicSpeaks(page: Page, on: boolean): Promise<void> {
  await page.evaluate(
    ({ name, on }) => {
      const speak = (window as unknown as Record<string, unknown>)[name];
      if (typeof speak !== "function")
        throw new Error(
          "fake microphone: this page has no scripted microphone",
        );
      (speak as (on: boolean) => void)(on);
    },
    { name: SPEAK_GLOBAL, on },
  );
}

/**
 * Answer every audio `getUserMedia` of the context's pages with `mic`, played
 * through Web Audio into a `MediaStreamAudioDestinationNode` — no capture
 * device at all. Chromium's own fake device (`--use-fake-device-for-media-stream`)
 * still goes through macOS's microphone permission, which a script's Chromium
 * never holds: every capture failed with `NotReadableError: Could not start
 * audio source` (2026-12-17, the headless shell and Chrome alike).
 *
 * The WAV is decoded here (16-bit PCM, any rate, channels mixed down) and
 * handed to the page in the init script, so no request carries it.
 */
export async function installFakeMicrophone(
  context: BrowserContext,
  mic: FakeMicrophone,
): Promise<void> {
  const clip =
    typeof mic === "string"
      ? null
      : decodeWav(await readFile(mic.wav), mic.wav);
  await context.addInitScript(
    ({ clip, speakGlobal }) => {
      const media = navigator.mediaDevices as MediaDevices | undefined;
      if (!media) return;
      const real = media.getUserMedia.bind(media);
      // A capture keeps real time past 30 s. A context whose output is all
      // zeros — a capture worklet pulled by its destination, writing
      // nothing — is moved by Chromium to a slower clock after ~30 s of
      // silence when its output is the fake one `--disable-audio-output`
      // gives (measured 2026-12-18: a 100 ms frame every ~310 ms from 30 s
      // on, so a WAV's words arrived late and torn). So every context the
      // page connects to its destination also plays a constant 1e-6
      // (−120 dBFS) into it: never silent, never heard (the output is
      // fake). No flaw: the page's audio output is the browser's, not ours.
      const hummed = new WeakSet<BaseAudioContext>();
      const connect = AudioNode.prototype.connect as (
        this: AudioNode,
        ...args: unknown[]
      ) => AudioNode;
      AudioNode.prototype.connect = function (
        this: AudioNode,
        ...args: unknown[]
      ) {
        const to = args[0];
        if (to instanceof AudioDestinationNode && !hummed.has(this.context)) {
          hummed.add(this.context);
          const hum = this.context.createConstantSource();
          hum.offset.value = 1e-6;
          connect.call(hum, to);
          hum.start();
        }
        return connect.apply(this, args);
      } as typeof AudioNode.prototype.connect;
      // A scripted microphone's voices: every capture's gain, set together.
      const voices: GainNode[] = [];
      let speaking = false;
      (window as unknown as Record<string, unknown>)[speakGlobal] = (
        on: boolean,
      ) => {
        speaking = on;
        for (const g of voices) g.gain.value = on ? 0.1 : 0;
      };
      // A WAV is ONE microphone per page, as a real one is: it starts
      // playing at the page's first capture, and a later capture hears it
      // from where it is then — never the file again from its start (two
      // captures of one page, as voice mode's hand-over makes, heard the
      // same words twice).
      let wavSource: Promise<{ ctx: AudioContext; node: AudioNode }> | null =
        null;
      const wav = (pcmClip: { sampleRate: number; pcm: string }) => {
        wavSource ??= (async () => {
          const ctx = new AudioContext({ sampleRate: pcmClip.sampleRate });
          await ctx.resume();
          const bytes = Uint8Array.from(atob(pcmClip.pcm), (c) =>
            c.charCodeAt(0),
          );
          const pcm = new Int16Array(bytes.buffer);
          const buffer = ctx.createBuffer(1, pcm.length, pcmClip.sampleRate);
          const data = buffer.getChannelData(0);
          for (let i = 0; i < pcm.length; i++) data[i] = pcm[i]! / 32768;
          const source = ctx.createBufferSource();
          source.buffer = buffer;
          source.start();
          return { ctx, node: source };
        })();
        return wavSource;
      };
      media.getUserMedia = async (constraints) => {
        if (!constraints?.audio) return real(constraints);
        if (clip) {
          const { ctx, node } = await wav(clip);
          const out = ctx.createMediaStreamDestination();
          node.connect(out);
          return out.stream;
        }
        const ctx = new AudioContext();
        await ctx.resume();
        const out = ctx.createMediaStreamDestination();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        gain.gain.value = speaking ? 0.1 : 0;
        voices.push(gain);
        osc.connect(gain).connect(out);
        osc.start();
        return out.stream;
      };
    },
    { clip, speakGlobal: SPEAK_GLOBAL },
  );
}

/** A WAV's samples as mono 16-bit PCM (base64) and its rate; anything else is refused. */
function decodeWav(
  file: Buffer,
  path: string,
): { sampleRate: number; pcm: string } {
  const refuse = (why: string): never => {
    throw new Error(
      `fake microphone: ${path} is not a 16-bit PCM WAV (${why})`,
    );
  };
  if (
    file.toString("ascii", 0, 4) !== "RIFF" ||
    file.toString("ascii", 8, 12) !== "WAVE"
  )
    refuse("no RIFF/WAVE header");
  let channels = 0;
  let sampleRate = 0;
  let data: Buffer | null = null;
  // Chunks in any order; unknown ones (afconvert's FLLR, LIST) skipped.
  for (let at = 12; at + 8 <= file.length;) {
    const id = file.toString("ascii", at, at + 4);
    const size = file.readUInt32LE(at + 4);
    const body = file.subarray(at + 8, at + 8 + size);
    if (id === "fmt ") {
      if (body.readUInt16LE(0) !== 1) refuse("not PCM");
      if (body.readUInt16LE(14) !== 16) refuse("not 16-bit");
      channels = body.readUInt16LE(2);
      sampleRate = body.readUInt32LE(4);
    } else if (id === "data") data = body;
    at += 8 + size + (size % 2);
  }
  if (data === null || channels === 0) return refuse("no fmt or data chunk");
  const frames = Math.floor(data.length / 2 / channels);
  const mono = Buffer.alloc(frames * 2);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++)
      sum += data.readInt16LE((i * channels + c) * 2);
    mono.writeInt16LE(Math.round(sum / channels), i * 2);
  }
  return { sampleRate, pcm: mono.toString("base64") };
}
