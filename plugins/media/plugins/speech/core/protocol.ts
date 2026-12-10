import { z } from "zod";

/**
 * The wire of one speech session: the page ⇄ the backend relay
 * (`machine/internal/relay.ts`) ⇄ the speech host (`python/equin_speech`).
 * The relay passes messages through untouched, so this one schema is spoken
 * end to end; the relay itself only ever sends an `error`.
 *
 * One socket per session. The first client message is `open`; then binary
 * client messages are audio — 16 kHz mono signed 16-bit little-endian PCM —
 * until `finish`, after which the host sends its last `final` and `done`.
 * Text messages are JSON.
 *
 * Step 2 (conversation mode) adds capabilities and message kinds; it never
 * changes the meaning of the ones below.
 */
export const SPEECH_WS_PATH = "/ws/media/speech";

/** Bump on any change below; the relay and host must speak the same one. */
export const SPEECH_PROTOCOL = 1;

/** The sample rate every audio frame is sent at. */
export const SPEECH_SAMPLE_RATE = 16_000;

export const SpeechClientMessageSchema = z.discriminatedUnion("t", [
  z.object({
    t: z.literal("open"),
    protocol: z.literal(SPEECH_PROTOCOL),
    capability: z.literal("transcribe"),
    engine: z.string().min(1),
  }),
  /** No more audio: flush, send the last `final`, then `done`. */
  z.object({ t: z.literal("finish") }),
]);
export type SpeechClientMessage = z.infer<typeof SpeechClientMessageSchema>;

/** Why a session could not run, as a closed set the page can act on. */
export const SpeechErrorKindSchema = z.enum([
  /** The engine's dependencies are not installed: the user must opt in. */
  "needs-setup",
  /** This machine cannot run the host (not macOS on Apple Silicon). */
  "unsupported",
  /** The host failed: its message says why. */
  "failed",
]);
export type SpeechErrorKind = z.infer<typeof SpeechErrorKindSchema>;

export const SpeechHostMessageSchema = z.discriminatedUnion("t", [
  /** The engine is loading its model (the first session after a start). */
  z.object({ t: z.literal("warming") }),
  /** The engine is loaded; audio sent from now on is transcribed. */
  z.object({ t: z.literal("ready") }),
  /** The not-yet-final tail of what is being said: replaced by the next. */
  z.object({ t: z.literal("partial"), text: z.string() }),
  /** Settled text, never revised: append it. */
  z.object({ t: z.literal("final"), text: z.string() }),
  /** Answer to `finish`: every `final` has been sent. */
  z.object({ t: z.literal("done") }),
  z.object({
    t: z.literal("error"),
    kind: SpeechErrorKindSchema,
    message: z.string(),
  }),
]);
export type SpeechHostMessage = z.infer<typeof SpeechHostMessageSchema>;
