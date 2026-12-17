import { z } from "zod";

/**
 * The wire of one speech session: the page ⇄ the backend relay
 * (`machine/internal/relay.ts`) ⇄ the speech host (`python/equin_speech`).
 * The relay passes messages through untouched but one: it answers the page's
 * `open` by sending the host `SpeechHostOpen` (the same, plus the engine's
 * model folder, which only the relay can resolve). The relay itself only
 * ever sends an `error`.
 *
 * One socket per session, one-shot: a close before `done` or `error` is a
 * lost session, never a reconnect. The first client message is `open`; then
 * binary client messages are audio — 16 kHz mono signed 16-bit little-endian
 * PCM — and `settle` at any point, until `finish`, after which the host
 * sends its last `final` and `done`. Text messages are JSON.
 */
export const SPEECH_WS_PATH = "/ws/media/speech";

/** Bump on any change below; the relay and host must speak the same one. */
export const SPEECH_PROTOCOL = 2;

/** The sample rate every audio frame is sent at. */
export const SPEECH_SAMPLE_RATE = 16_000;

const OpenFields = {
  t: z.literal("open"),
  protocol: z.literal(SPEECH_PROTOCOL),
  capability: z.literal("transcribe"),
  engine: z.string().min(1),
};

export const SpeechClientMessageSchema = z.discriminatedUnion("t", [
  z.object(OpenFields),
  /**
   * Everything heard so far becomes `final` now, and the stream stays open:
   * the host flushes (the engine's tail heard against silence), sends the
   * finals and then `settled`. For a caller that decides a pause ends a
   * turn and must not wait for, or lose, the last words.
   */
  z.object({ t: z.literal("settle") }),
  /** No more audio: flush, send the last `final`, then `done`. */
  z.object({ t: z.literal("finish") }),
]);
export type SpeechClientMessage = z.infer<typeof SpeechClientMessageSchema>;

/**
 * What the relay sends the host in place of the page's `open`: the engine's
 * model folder, resolved from its installed dependency. The host loads an
 * engine on the first session that names it, so an engine installed after
 * the host started is served without a restart.
 */
export const SpeechHostOpenSchema = z.object({
  ...OpenFields,
  modelDir: z.string().min(1),
});
export type SpeechHostOpen = z.infer<typeof SpeechHostOpenSchema>;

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
  /** Answer to `settle`, in order: every `final` it settled has been sent. */
  z.object({ t: z.literal("settled") }),
  /** Answer to `finish`: every `final` has been sent. */
  z.object({ t: z.literal("done") }),
  z.object({
    t: z.literal("error"),
    kind: SpeechErrorKindSchema,
    message: z.string(),
  }),
]);
export type SpeechHostMessage = z.infer<typeof SpeechHostMessageSchema>;
