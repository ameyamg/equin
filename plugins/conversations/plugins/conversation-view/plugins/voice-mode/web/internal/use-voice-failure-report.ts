import { useEffect } from "react";
import { clientLog } from "@plugins/primitives/plugins/log-channels/web";
import { report } from "@plugins/reports/web";
import {
  VOICE_FAILURE_LABEL,
  type VoiceFailurePart,
  type VoiceModeFailedPayload,
} from "../../core";
import type { VoiceFeed, VoiceMode } from "./use-voice-mode";

/** What of voice mode has failed, or null while every part works. */
export interface VoiceFailure {
  part: VoiceFailurePart;
  message: string;
}

/**
 * The failure that turns the surface yellow, by part: the voice, the
 * microphone, the reply's stream. One at a time: after a backend restart all
 * three fail together, and the voice is what the user hears stop.
 */
export function voiceFailureOf(
  mode: Pick<VoiceMode, "session" | "listening">,
  feed: VoiceFeed,
): VoiceFailure | null {
  if (mode.session.kind === "error")
    return { part: "voice", message: mode.session.message };
  if (mode.listening.session.kind === "error")
    return { part: "microphone", message: mode.listening.session.message };
  if (feed.kind === "error")
    return { part: "reply-stream", message: feed.message };
  return null;
}

/**
 * Files each failure of voice mode while it is on — once per failure: the
 * same part with the same message is one report until it clears (a Restart
 * that fails again the same way is a new occurrence). A failure is never only
 * a colour on the surface: it reaches Reports and the voice-mode log.
 */
export function useVoiceFailureReport(
  conversationId: string,
  on: boolean,
  failure: VoiceFailure | null,
): void {
  const part = on ? (failure?.part ?? null) : null;
  const message = on ? (failure?.message ?? null) : null;
  useEffect(() => {
    if (part === null || message === null) return;
    clientLog(
      "voice-mode",
      `${conversationId} failed: ${VOICE_FAILURE_LABEL[part]} — ${message}`,
    );
    const data = {
      part,
      message,
      conversationId,
    } satisfies VoiceModeFailedPayload;
    void report({
      kind: "voice-mode-failed",
      source: "client-voice-mode",
      message: `${VOICE_FAILURE_LABEL[part]} in voice mode: ${message}`,
      url: window.location.href,
      userAgent: navigator.userAgent,
      data,
    });
  }, [conversationId, part, message]);
}
