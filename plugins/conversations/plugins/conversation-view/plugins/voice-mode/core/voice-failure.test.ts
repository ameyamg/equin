import { describe, expect, test } from "bun:test";
import { voiceModeFailedFingerprint } from "./voice-failure";

describe("voiceModeFailedFingerprint", () => {
  test("folds the same failure across conversations and close codes", () => {
    const a = voiceModeFailedFingerprint({
      part: "voice",
      message: "The speech session ended unexpectedly (close 1006).",
      conversationId: "conv-1",
    });
    const b = voiceModeFailedFingerprint({
      part: "voice",
      message: "The speech session ended unexpectedly (close 1001).",
      conversationId: "conv-2",
    });
    expect(a).toBe(b);
  });

  test("keeps the parts apart", () => {
    const message = "The speech session ended unexpectedly (close 1006).";
    expect(
      voiceModeFailedFingerprint({
        part: "voice",
        message,
        conversationId: "c",
      }),
    ).not.toBe(
      voiceModeFailedFingerprint({
        part: "microphone",
        message,
        conversationId: "c",
      }),
    );
  });
});
