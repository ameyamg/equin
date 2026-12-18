import { describe, expect, test } from "bun:test";
import {
  VOICE_START_OFF,
  voiceStart,
  type VoiceStartAction,
  type VoiceStartEvent,
  type VoiceStartState,
} from "./voice-start";

/** Run events from off, collecting every action that is not `none`. */
function run(events: readonly VoiceStartEvent[]): {
  state: VoiceStartState;
  actions: VoiceStartAction[];
} {
  let state = VOICE_START_OFF;
  const actions: VoiceStartAction[] = [];
  for (const event of events) {
    const step = voiceStart(state, event);
    state = step.state;
    if (step.action.kind !== "none") actions.push(step.action);
  }
  return { state, actions };
}

const turn = (words: string): VoiceStartEvent => ({ kind: "turn", words });
const ear = (quiet: boolean): VoiceStartEvent => ({ kind: "ear", quiet });
const launched: VoiceStartEvent = {
  kind: "launched",
  start: 1,
  conversationId: "c1",
};
const ready: VoiceStartEvent = { kind: "ready", conversationId: "c1" };

describe("voiceStart", () => {
  test("the first turn launches, once", () => {
    const { actions, state } = run([
      { kind: "start", start: 1 },
      ear(false),
      turn("Find why the build is slow."),
      ear(true),
    ]);
    expect(actions).toEqual([
      { kind: "launch", start: 1, words: "Find why the build is slow." },
    ]);
    expect(state.phase).toBe("launching");
  });

  test("turns said while it launches go to the conversation once, in order", () => {
    const { actions } = run([
      { kind: "start", start: 1 },
      turn("Find why the build is slow."),
      turn("Also check the tests."),
      launched,
      turn("And the logs."),
      ready,
    ]);
    expect(actions).toEqual([
      { kind: "launch", start: 1, words: "Find why the build is slow." },
      {
        kind: "hand-over",
        conversationId: "c1",
        turns: ["Also check the tests.", "And the logs."],
      },
    ]);
  });

  test("nothing is handed over while a turn is being heard; it is, once it ends", () => {
    const mid = run([
      { kind: "start", start: 1 },
      turn("Find why the build is slow."),
      launched,
      ear(false),
      ready,
    ]);
    expect(mid.actions.map((a) => a.kind)).toEqual(["launch"]);
    expect(mid.state.phase).toBe("opened");
    const after = run([
      { kind: "start", start: 1 },
      turn("Find why the build is slow."),
      launched,
      ear(false),
      ready,
      turn("Wait, the tests too."),
      ear(true),
    ]);
    expect(after.actions.at(-1)).toEqual({
      kind: "hand-over",
      conversationId: "c1",
      turns: ["Wait, the tests too."],
    });
    expect(after.state).toEqual(VOICE_START_OFF);
  });

  test("the hand-over waits for the conversation's own ear", () => {
    const { actions } = run([
      { kind: "start", start: 1 },
      turn("Go."),
      launched,
      ear(true),
    ]);
    expect(actions.map((a) => a.kind)).toEqual(["launch"]);
  });

  test("another conversation's ear does not take this one's turns", () => {
    const { actions } = run([
      { kind: "start", start: 1 },
      turn("Go."),
      launched,
      { kind: "ready", conversationId: "other" },
    ]);
    expect(actions.map((a) => a.kind)).toEqual(["launch"]);
  });

  test("after the hand-over, nothing more is handed or launched", () => {
    const { actions } = run([
      { kind: "start", start: 1 },
      turn("Go."),
      launched,
      ready,
      turn("late"),
      ready,
    ]);
    expect(actions.map((a) => a.kind)).toEqual(["launch", "hand-over"]);
  });

  test("a failed launch keeps every word said, and closes the ear", () => {
    const { actions, state } = run([
      { kind: "start", start: 1 },
      turn("Find why the build is slow."),
      turn("And the tests."),
      { kind: "launch-failed", start: 1, message: "no computer" },
    ]);
    expect(state).toEqual({
      phase: "failed",
      words: "Find why the build is slow. And the tests.",
      message: "no computer",
    });
    expect(actions.at(-1)).toEqual({ kind: "close", dropped: [] });
  });

  test("a task filed and not started closes the ear", () => {
    const { actions, state } = run([
      { kind: "start", start: 1 },
      turn("Go."),
      { kind: "not-started", start: 1 },
    ]);
    expect(state).toEqual(VOICE_START_OFF);
    expect(actions.at(-1)).toEqual({ kind: "close", dropped: [] });
  });

  test("voice mode off before the hand-over drops the queued turns, loudly", () => {
    const { actions } = run([
      { kind: "start", start: 1 },
      turn("Go."),
      launched,
      turn("more"),
      { kind: "lost", conversationId: "c1" },
    ]);
    expect(actions.at(-1)).toEqual({ kind: "close", dropped: ["more"] });
  });

  test("cancel before the first turn launches nothing", () => {
    const { actions, state } = run([
      { kind: "start", start: 1 },
      { kind: "cancel" },
      turn("Go."),
    ]);
    expect(actions).toEqual([{ kind: "close", dropped: [] }]);
    expect(state).toEqual(VOICE_START_OFF);
  });

  test("a second press while starting changes nothing", () => {
    const { state } = run([
      { kind: "start", start: 1 },
      turn("Go."),
      { kind: "start", start: 1 },
    ]);
    expect(state.phase).toBe("launching");
  });

  test("empty words are not a turn", () => {
    const { actions } = run([{ kind: "start", start: 1 }, turn("  ")]);
    expect(actions).toEqual([]);
  });

  test("a launch answering after its start ended, or another start's, changes nothing", () => {
    const ended = run([
      { kind: "start", start: 1 },
      turn("Go."),
      { kind: "cancel" },
      launched,
    ]);
    expect(ended.state).toEqual(VOICE_START_OFF);
    const other = run([
      { kind: "start", start: 1 },
      turn("Go."),
      { kind: "cancel" },
      { kind: "start", start: 2 },
      turn("Again."),
      launched,
      { kind: "launch-failed", start: 1, message: "late" },
    ]);
    expect(other.state.phase).toBe("launching");
  });
});
