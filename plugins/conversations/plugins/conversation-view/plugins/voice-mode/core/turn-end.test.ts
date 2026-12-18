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
      "Remind me to",
      "The problem is that when I pause,",
      "Montre-moi les journaux de",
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

const FINISHED = { kind: "judged", complete: 0.9 } as const;
const UNFINISHED = { kind: "judged", complete: 0.1 } as const;

describe("listen", () => {
  test("a pause judges; judged finished, it settles and the settled words are sent once", () => {
    const { state, actions } = run([
      { kind: "partial", text: "Why did those" },
      { kind: "final", text: "Why did those two tests" },
      { kind: "partial", text: "fail to" },
      { kind: "pause" },
      FINISHED,
      // The draft (the last ~2 s) settles into finals.
      { kind: "final", text: "fail to load?" },
      { kind: "settled" },
      { kind: "settled" },
    ]);
    expect(actions).toEqual([
      { kind: "judge" },
      { kind: "settle" },
      { kind: "send", text: "Why did those two tests fail to load?" },
    ]);
    expect(state).toEqual(QUIET);
  });

  test("judged unfinished: nothing settled or sent; their voice brings the turn back, judged whole again", () => {
    const waiting = run([
      { kind: "partial", text: "I want you to look at the" },
      { kind: "pause" },
      UNFINISHED,
    ]);
    expect(waiting.actions).toEqual([{ kind: "judge" }]);
    expect(waiting.state.phase).toBe("unfinished");
    expect(waiting.state.why).toBe("audio");
    // Words trailing the voice change nothing: only the voice does.
    const trailing = run(
      [{ kind: "partial", text: "I want you to look at the build" }],
      waiting.state,
    );
    expect(trailing.state.phase).toBe("unfinished");
    const done = run(
      [
        { kind: "voice" },
        { kind: "partial", text: "I want you to look at the build logs" },
        { kind: "pause" },
        FINISHED,
        { kind: "final", text: "I want you to look at the build logs." },
        { kind: "settled" },
      ],
      trailing.state,
    );
    expect(done.actions).toEqual([
      { kind: "judge" },
      { kind: "settle" },
      { kind: "send", text: "I want you to look at the build logs." },
    ]);
  });

  test("judged unfinished, then silence: settled and sent as it is after the unfinished pause", () => {
    const { state, actions } = run([
      { kind: "partial", text: "Never mind" },
      { kind: "pause" },
      UNFINISHED,
      { kind: "pause" },
      { kind: "unfinished-pause" },
      { kind: "final", text: "Never mind." },
      { kind: "settled" },
    ]);
    expect(actions).toEqual([
      { kind: "judge" },
      { kind: "settle" },
      { kind: "send", text: "Never mind." },
    ]);
    expect(state).toEqual(QUIET);
  });

  test("judged finished but ending on a filler: unfinished by its words; sent after the pause, as it is", () => {
    const held = run([
      { kind: "partial", text: "Run the build, and" },
      { kind: "pause" },
      FINISHED,
      { kind: "final", text: "Run the build, and so" },
      { kind: "settled" },
    ]);
    expect(held.actions).toEqual([{ kind: "judge" }, { kind: "settle" }]);
    expect(held.state.phase).toBe("unfinished");
    expect(held.state.why).toBe("words");
    const sent = run(
      [{ kind: "unfinished-pause" }, { kind: "settled" }],
      held.state,
    );
    expect(sent.actions).toEqual([
      { kind: "settle" },
      { kind: "send", text: "Run the build, and so" },
    ]);
  });

  test("a held turn joined by what comes next", () => {
    const held = run([
      { kind: "final", text: "Run the build, and so" },
      { kind: "pause" },
      FINISHED,
      { kind: "settled" },
    ]);
    const done = run(
      [
        { kind: "voice" },
        { kind: "partial", text: "push it" },
        { kind: "pause" },
        FINISHED,
        { kind: "final", text: "push it." },
        { kind: "settled" },
      ],
      held.state,
    );
    expect(done.actions).toEqual([
      { kind: "judge" },
      { kind: "settle" },
      { kind: "send", text: "Run the build, and so push it." },
    ]);
  });

  test("voice while judging: the verdict is out of date and ignored", () => {
    const { state, actions } = run([
      { kind: "partial", text: "Check the" },
      { kind: "pause" },
      { kind: "voice" },
      FINISHED,
    ]);
    expect(actions).toEqual([{ kind: "judge" }]);
    expect(state.phase).toBe("hearing");
  });

  test("voice or words during the settle: they went on talking, nothing is sent", () => {
    const voiced = run([
      { kind: "partial", text: "Check the logs" },
      { kind: "pause" },
      FINISHED,
      { kind: "voice" },
      { kind: "final", text: "Check the logs" },
      { kind: "settled" },
    ]);
    expect(voiced.actions).toEqual([{ kind: "judge" }, { kind: "settle" }]);
    expect(voiced.state.phase).toBe("hearing");

    const worded = run([
      { kind: "partial", text: "Check the" },
      { kind: "pause" },
      FINISHED,
      { kind: "final", text: "Check the" },
      { kind: "partial", text: "logs" },
      { kind: "settled" },
    ]);
    expect(worded.state.phase).toBe("hearing");
    expect(heardText(worded.state)).toBe("Check the logs");
  });

  test("a pause with nothing heard judges nothing; an empty settle sends nothing", () => {
    expect(run([{ kind: "pause" }]).actions).toEqual([]);
    const { state, actions } = run([
      { kind: "partial", text: "  " },
      { kind: "partial", text: "hm" },
      { kind: "partial", text: "" },
      { kind: "pause" },
      FINISHED,
      { kind: "settled" },
    ]);
    expect(actions).toEqual([{ kind: "judge" }, { kind: "settle" }]);
    expect(state).toEqual(QUIET);
  });

  test("punctuation alone (the engine's draft over silence) starts no turn and is never sent", () => {
    // The "." a settle leaves behind: it used to start a turn whose settle
    // left another, a settle every few hundred ms in silence.
    const dot = run([
      { kind: "partial", text: "." },
      { kind: "final", text: " ?" },
      { kind: "pause" },
    ]);
    expect(dot.actions).toEqual([]);
    expect(dot.state).toEqual(QUIET);
    // Nor does it lead the next turn.
    expect(
      heardText(run([{ kind: "partial", text: "Run it" }], dot.state).state),
    ).toBe("Run it");
    // Settled while a "." draft is left: nothing went on, the turn goes.
    const { actions } = run([
      { kind: "partial", text: "Run the build" },
      { kind: "pause" },
      FINISHED,
      { kind: "final", text: "Run the build" },
      { kind: "partial", text: "." },
      { kind: "settled" },
    ]);
    expect(actions).toEqual([
      { kind: "judge" },
      { kind: "settle" },
      { kind: "send", text: "Run the build" },
    ]);
  });

  test("timers and verdicts out of their phase mean nothing", () => {
    expect(
      run([
        { kind: "final", text: "hi" },
        { kind: "unfinished-pause" },
        FINISHED,
        { kind: "settled" },
      ]).actions,
    ).toEqual([]);
  });
});

describe("a cut-in", () => {
  test("starts the turn with what was said over the voice; the engine's draft goes on", () => {
    const { state, actions } = run([
      { kind: "cut-in", finals: "Wait.", partial: "hold" },
      { kind: "partial", text: "hold on" },
      { kind: "pause" },
      FINISHED,
      { kind: "final", text: "hold on." },
      { kind: "settled" },
    ]);
    expect(actions).toEqual([
      { kind: "judge" },
      { kind: "settle" },
      { kind: "send", text: "Wait. hold on." },
    ]);
    expect(state).toEqual(QUIET);
  });
});
