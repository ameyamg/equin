import { describe, expect, test } from "bun:test";
import {
  QUIET,
  endsUnfinished,
  heardText,
  listen,
  type ListenAction,
  type ListenEvent,
  type ListenState,
} from "./turn-end";

/** Run events from `start`, collecting every action that is not `none`. */
function run(
  events: readonly ListenEvent[],
  start: ListenState = QUIET,
): { state: ListenState; actions: ListenAction[] } {
  let state = start;
  const actions: ListenAction[] = [];
  for (const e of events) {
    const step = listen(state, e);
    state = step.state;
    if (step.action.kind !== "none") actions.push(step.action);
  }
  return { state, actions };
}

describe("endsUnfinished", () => {
  test("fillers and trailing conjunctions, in English and French", () => {
    for (const t of [
      "Run the build, uh",
      "Run the build, and so",
      "Run the build and then.",
      "Lance le build, euh",
      "Lance le build et du coup",
      "I checked the",
      "Um.",
    ])
      expect(endsUnfinished(t)).toBe(true);
  });

  test("a finished sentence, a question, and words that only look like fillers", () => {
    for (const t of [
      "Run the build.",
      "Why did those two tests fail to load?",
      "Do you know?",
      "I think so",
      "Fais-le",
      "Pick option a",
      "Handsome",
    ])
      expect(endsUnfinished(t)).toBe(false);
  });
});

describe("listen", () => {
  test("a pause settles; settled words are sent once, the ending intact", () => {
    const { state, actions } = run([
      { kind: "partial", text: "Why did those" },
      { kind: "final", text: "Why did those two tests" },
      { kind: "partial", text: "fail to" },
      { kind: "pause" },
      // The draft (the last ~2 s) settles into finals.
      { kind: "final", text: "fail to load?" },
      { kind: "settled" },
      { kind: "settled" },
    ]);
    expect(actions).toEqual([
      { kind: "settle" },
      { kind: "send", text: "Why did those two tests fail to load?" },
    ]);
    expect(state).toEqual(QUIET);
  });

  test("an unfinished ending is held, then joined by what comes next", () => {
    const held = run([
      { kind: "partial", text: "Run the build, and" },
      { kind: "pause" },
      { kind: "final", text: "Run the build, and so" },
      { kind: "settled" },
    ]);
    expect(held.actions).toEqual([
      { kind: "settle" },
      { kind: "hold", text: "Run the build, and so" },
    ]);
    expect(held.state.phase).toBe("holding");
    // A pause while holding (silence) settles nothing and sends nothing.
    expect(run([{ kind: "pause" }], held.state).actions).toEqual([]);

    const done = run(
      [
        { kind: "partial", text: "push it" },
        { kind: "pause" },
        { kind: "final", text: "push it." },
        { kind: "settled" },
      ],
      held.state,
    );
    expect(done.actions).toEqual([
      { kind: "settle" },
      { kind: "send", text: "Run the build, and so push it." },
    ]);
  });

  test("words after the settle: they went on talking, nothing is sent", () => {
    const { state, actions } = run([
      { kind: "partial", text: "Check the" },
      { kind: "pause" },
      { kind: "final", text: "Check the" },
      { kind: "partial", text: "logs" },
      { kind: "settled" },
    ]);
    expect(actions).toEqual([{ kind: "settle" }]);
    expect(state.phase).toBe("hearing");
    expect(heardText(state)).toBe("Check the logs");
  });

  test("a pause with nothing heard settles nothing; an empty settle sends nothing", () => {
    expect(run([{ kind: "pause" }]).actions).toEqual([]);
    const { state, actions } = run([
      { kind: "partial", text: "  " },
      { kind: "partial", text: "hm" },
      { kind: "partial", text: "" },
      { kind: "pause" },
      { kind: "settled" },
    ]);
    expect(actions).toEqual([{ kind: "settle" }]);
    expect(state).toEqual(QUIET);
  });
});

describe("a held turn", () => {
  test("is sent after a long pause with no voice, as it is", () => {
    const { actions, state } = run([
      { kind: "final", text: "Run the build, and so" },
      { kind: "pause" },
      { kind: "settled" },
      { kind: "held-pause" },
    ]);
    expect(actions).toEqual([
      { kind: "settle" },
      { kind: "hold", text: "Run the build, and so" },
      { kind: "send", text: "Run the build, and so" },
    ]);
    expect(state).toEqual(QUIET);
  });
  test("the held pause means nothing outside holding", () => {
    expect(
      run([{ kind: "final", text: "hi" }, { kind: "held-pause" }]).actions,
    ).toEqual([]);
  });
});

describe("a cut-in", () => {
  test("starts the turn with what was said over the voice; the engine's draft goes on", () => {
    const { state, actions } = run([
      { kind: "cut-in", finals: "Wait.", partial: "hold" },
      { kind: "partial", text: "hold on" },
      { kind: "pause" },
      { kind: "final", text: "hold on." },
      { kind: "settled" },
    ]);
    expect(actions).toEqual([
      { kind: "settle" },
      { kind: "send", text: "Wait. hold on." },
    ]);
    expect(state).toEqual(QUIET);
  });
});
