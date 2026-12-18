import { z } from "zod";

/**
 * What of voice mode failed while it was on: the voice (the speak session),
 * the microphone (the transcribe session) or the reply's stream (the
 * conversation's partial message). Each turns the surface yellow ("Voice
 * stopped", "Not listening", "Not read aloud"); each is filed as a
 * `voice-mode-failed` report, so a failure is never only a colour on screen
 * (conv-1797622140-4h44ec, 2026-12-18: main's backend restarted under a
 * spoken reply, the surface turned yellow and nothing recorded which part
 * failed or why).
 */
export const VoiceFailurePartSchema = z.enum([
  "voice",
  "microphone",
  "reply-stream",
]);
export type VoiceFailurePart = z.infer<typeof VoiceFailurePartSchema>;

export const VoiceModeFailedPayloadSchema = z.object({
  part: VoiceFailurePartSchema,
  /** The failure's own words (the session's or the stream's error). */
  message: z.string(),
  conversationId: z.string(),
});
export type VoiceModeFailedPayload = z.infer<
  typeof VoiceModeFailedPayloadSchema
>;

/** The surface's words for each part, shared by the report and its task. */
export const VOICE_FAILURE_LABEL: Record<VoiceFailurePart, string> = {
  voice: "The voice stopped",
  microphone: "The microphone stopped listening",
  "reply-stream": "The reply's stream was lost",
};

/**
 * One report per part and kind of failure: the message with its numbers
 * dropped (a close code, a port), so the same failure on another conversation
 * or another close code folds onto one row.
 */
export function voiceModeFailedFingerprint(d: VoiceModeFailedPayload): string {
  return `voice-mode-failed:${d.part}:${d.message.replace(/\d+/g, "#")}`;
}
