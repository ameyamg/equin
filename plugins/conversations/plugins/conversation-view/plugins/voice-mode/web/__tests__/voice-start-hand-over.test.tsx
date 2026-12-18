import { describe, expect, test } from "vitest";
import { renderHook } from "@testing-library/react";
import {
  dispatchVoiceStart,
  startVoiceConversation,
  takeHandedTurns,
  useVoiceStartHolds,
  voiceStartLaunched,
  voiceStartState,
} from "../internal/voice-start-store";
import { useVoiceModeOn } from "../internal/voice-mode-store";

const neverLaunch = () => Promise.reject(new Error("not launched here"));

/** The id of the start under way (it launches). */
function voiceStartStart(): number {
  const s = voiceStartState();
  if (s.phase !== "launching") throw new Error(`no launch: ${s.phase}`);
  return s.start;
}

// A conversation started by voice: the start's ear hears the user until the
// conversation's own ear is open and the user is quiet. Nothing said in that
// time may be lost or sent twice, and the conversation opens in voice mode.
describe("the hand-over from the start's ear to the conversation's", () => {
  test("voice mode is on for the conversation as soon as it exists", () => {
    startVoiceConversation(neverLaunch);
    expect(dispatchVoiceStart({ kind: "turn", words: "Go." }).kind).toBe(
      "launch",
    );
    const on = renderHook(() => useVoiceModeOn("conv-a"));
    const holds = renderHook(() => useVoiceStartHolds("conv-a"));
    expect(on.result.current).toBe(false);
    voiceStartLaunched(
      voiceStartStart(),
      { kind: "started", conversationId: "conv-a" },
      0,
    );
    on.rerender();
    holds.rerender();
    expect(on.result.current).toBe(true);
    // Its own ear waits: the start still holds the microphone.
    expect(holds.result.current).toBe(true);
    dispatchVoiceStart({ kind: "cancel" });
  });

  test("turns said meanwhile reach the conversation once, in order", () => {
    startVoiceConversation(neverLaunch);
    dispatchVoiceStart({ kind: "turn", words: "Find the slow test." });
    dispatchVoiceStart({ kind: "turn", words: "Also the flaky one." });
    voiceStartLaunched(
      voiceStartStart(),
      { kind: "started", conversationId: "conv-b" },
      0,
    );
    dispatchVoiceStart({ kind: "ear", quiet: false });
    dispatchVoiceStart({ kind: "turn", words: "Thanks." });
    dispatchVoiceStart({ kind: "ready", conversationId: "conv-b" });
    // Still talking: no hand-over yet.
    expect(takeHandedTurns("conv-b")).toEqual([]);
    dispatchVoiceStart({ kind: "ear", quiet: true });
    expect(takeHandedTurns("conv-b")).toEqual([
      "Also the flaky one.",
      "Thanks.",
    ]);
    expect(takeHandedTurns("conv-b")).toEqual([]);
    expect(voiceStartState().phase).toBe("off");
    // After the hand-over the start's ear hears nothing more.
    dispatchVoiceStart({ kind: "turn", words: "late" });
    expect(takeHandedTurns("conv-b")).toEqual([]);
  });

  test("a task filed without starting ends the start", () => {
    startVoiceConversation(neverLaunch);
    dispatchVoiceStart({ kind: "turn", words: "Go." });
    voiceStartLaunched(voiceStartStart(), { kind: "not-started" }, 0);
    expect(voiceStartState().phase).toBe("off");
  });

  test("End while the task files: the conversation it opens is not in voice mode", () => {
    startVoiceConversation(neverLaunch);
    dispatchVoiceStart({ kind: "turn", words: "Go." });
    const start = voiceStartStart();
    dispatchVoiceStart({ kind: "cancel" });
    voiceStartLaunched(start, { kind: "started", conversationId: "conv-c" }, 0);
    const on = renderHook(() => useVoiceModeOn("conv-c"));
    expect(on.result.current).toBe(false);
    expect(voiceStartState().phase).toBe("off");
  });
});
