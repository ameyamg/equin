import { describe, expect, test } from "bun:test";
import {
  NO_BARGE,
  bargeIn,
  classifyOverlap,
  isStopCommand,
  judgeOverlap,
  withoutEchoPrefix,
  type BargeAction,
  type BargeEvent,
  type BargeState,
} from "./barge-in";

/** What the voice is saying in these tests. */
const SPOKEN = [
  "They never reached my change.",
  "Both files stop while loading, on a generated file that is missing.",
];
const ctx = { spoken: SPOKEN, voiced: true, audible: true };

function run(events: readonly BargeEvent[], c = ctx) {
  let state: BargeState = NO_BARGE;
  const actions: BargeAction[] = [];
  for (const e of events) {
    const step = bargeIn(state, e, c);
    state = step.state;
    actions.push(step.action);
  }
  return { state, actions };
}

describe("classifyOverlap — what was heard while the voice played", () => {
  test("real speech over the voice cuts in", () => {
    expect(classifyOverlap("No, hold on", ctx)).toBe("speech");
    expect(
      classifyOverlap("Wait, actually, let's look at the report first.", ctx),
    ).toBe("speech");
  });

  test("a user reusing words of the reply is still speech, not echo", () => {
    expect(classifyOverlap("No, the generated file", ctx)).toBe("speech");
    expect(classifyOverlap("which file is missing", ctx)).toBe("speech");
  });

  test("the voice's own words coming back are echo — whole runs, or one of its words", () => {
    expect(classifyOverlap("both files stop while loading", ctx)).toBe("echo");
    // A word misheard in the echo does not make it speech.
    expect(classifyOverlap("never reached my chains", ctx)).toBe("echo");
    expect(classifyOverlap("loading", ctx)).toBe("echo");
  });

  test("backchannels never cut in, in English and French", () => {
    for (const t of [
      "Mm-hmm.",
      "Uh-huh",
      "yeah, right",
      "Okay.",
      "I see",
      "got it",
      "oui",
      "d'accord",
    ])
      expect(classifyOverlap(t, ctx)).toBe("backchannel");
  });

  test("words with no voice under them, or the engine's made-up phrases, are noise", () => {
    expect(classifyOverlap("No, hold on", { ...ctx, voiced: false })).toBe(
      "noise",
    );
    expect(classifyOverlap("Thank you.", ctx)).toBe("noise");
  });

  test("stop, alone, is stop — even though the reply says 'stop'", () => {
    for (const t of ["Stop.", "stop it", "Please stop!", "arrête"])
      expect(classifyOverlap(t, ctx)).toBe("stop");
    // Not alone: an ordinary cut-in, sent as a turn.
    expect(classifyOverlap("stop the build and tell me", ctx)).toBe("speech");
  });

  test("one new word is unsure; nothing is nothing", () => {
    expect(classifyOverlap("Wait", ctx)).toBe("unsure");
    expect(classifyOverlap(" . ", ctx)).toBe("nothing");
  });
});

describe("judgeOverlap — the voice's echo, then the user, in one stretch", () => {
  const reply = {
    spoken: [
      "Sure, I looked at the build.",
      "It failed on the type check.",
      "The fix is one line.",
      "Should I push it?",
    ],
    voiced: true,
  };

  test("the echo run is left out; the user's words are judged alone", () => {
    expect(judgeOverlap("Sure, I looked at the build. Stop.", reply)).toEqual({
      as: "stop",
      text: "Stop.",
    });
    expect(
      judgeOverlap(
        "Sure, I looked at the build. Wait, actually, look at the report first.",
        reply,
      ),
    ).toEqual({
      as: "speech",
      text: "Wait, actually, look at the report first.",
    });
  });

  test("an echo running from one sentence into the next, a word misheard, is echo", () => {
    // Measured: the engine heard "put" for "push" across two sentences.
    expect(classifyOverlap("one line. Should I put", reply)).toBe("echo");
  });

  test("a hum, however the engine spells it, never cuts in — inside the echo too", () => {
    // Measured spellings of a recorded "mm-hmm" over the voice.
    for (const heard of ["MMH", "M M huh", "MM Hum", "Mhm.", "Hmm"])
      expect(classifyOverlap(heard, reply)).toBe("backchannel");
    // "it" is a backchannel word too ("got it"): a hum either way.
    expect(classifyOverlap("MMH it", reply)).toBe("backchannel");
    expect(
      classifyOverlap("build. M M huh it failed on the type.", reply),
    ).toBe("echo");
  });

  test("a backchannel before the user's words leaves them judged", () => {
    expect(classifyOverlap("Okay, stop.", reply)).toBe("stop");
    expect(classifyOverlap("Yeah, wait, check the logs first.", reply)).toBe(
      "speech",
    );
  });

  test("one misheard word after an echo run stays with it", () => {
    expect(judgeOverlap("the fix is one lime", reply).as).toBe("echo");
  });

  test("a reply's words said by the user, not after an echo run, are untouched", () => {
    expect(judgeOverlap("No, push it later", reply)).toEqual({
      as: "speech",
      text: "No, push it later",
    });
  });
});

describe("isStopCommand", () => {
  test("only a whole stop phrase", () => {
    expect(isStopCommand("Stop.")).toBe(true);
    expect(isStopCommand("STOP STOP")).toBe(true);
    expect(isStopCommand("stop the build")).toBe(false);
    expect(isStopCommand("don't stop")).toBe(false);
  });
});

describe("bargeIn — the reducer over the engine's words", () => {
  test("a cut after the voice's echo carries only the user's words", () => {
    const { actions } = run([
      { kind: "final", text: "They never reached" },
      { kind: "partial", text: "my change. No, hold on" },
    ]);
    expect(actions.at(-1)).toEqual({
      kind: "cut",
      text: "No, hold on",
      finals: "",
      partial: "No, hold on",
      stop: false,
    });
  });

  test("a first word ducks the voice, the second cuts in with all of it", () => {
    const { actions, state } = run([
      { kind: "partial", text: "No" },
      { kind: "partial", text: "No, hold" },
    ]);
    expect(actions[0]).toEqual({ kind: "duck" });
    expect(actions[1]).toEqual({
      kind: "cut",
      text: "No, hold",
      finals: "",
      partial: "No, hold",
      stop: false,
    });
    expect(state).toEqual(NO_BARGE);
  });

  test("a settled unsure word is kept and joins what follows", () => {
    const { actions } = run([
      { kind: "final", text: "Wait." },
      { kind: "partial", text: "what about" },
    ]);
    expect(actions[0]).toEqual({ kind: "duck" });
    expect(actions[1]).toMatchObject({
      kind: "cut",
      text: "Wait. what about",
      finals: "Wait.",
      partial: "what about",
    });
  });

  test("an echo final is dropped, and the next words are judged alone", () => {
    const { actions } = run([
      { kind: "partial", text: "both files" },
      { kind: "final", text: "both files stop while loading" },
      { kind: "partial", text: "hold on" },
    ]);
    expect(actions[0]).toEqual({ kind: "unduck" });
    expect(actions[1]).toEqual({
      kind: "drop",
      text: "both files stop while loading",
      as: "echo",
    });
    expect(actions[2]).toMatchObject({ kind: "cut", text: "hold on" });
  });

  test("an 'mm-hmm' ducks while it is a draft, is dropped once final, and the voice comes back", () => {
    const { actions } = run([
      { kind: "partial", text: "Mm" },
      { kind: "final", text: "Mm-hmm." },
      { kind: "partial", text: "" },
    ]);
    expect(actions).toEqual([
      { kind: "duck" },
      { kind: "drop", text: "Mm-hmm.", as: "backchannel" },
      { kind: "unduck" },
    ]);
  });

  test("a cough the engine made words of, with no voice under them, never cuts in", () => {
    const { actions } = run(
      [
        { kind: "partial", text: "Thank" },
        { kind: "final", text: "Thank you." },
      ],
      { ...ctx, voiced: false },
    );
    expect(actions.every((a) => a.kind !== "cut")).toBe(true);
    expect(actions[1]).toMatchObject({ kind: "drop", as: "noise" });
  });

  test("'stop' cuts in as a stop", () => {
    const { actions } = run([{ kind: "partial", text: "Stop." }]);
    expect(actions[0]).toMatchObject({ kind: "cut", stop: true });
  });
});

describe("review cases", () => {
  const reply = ["I think it should work now.", "Run the tests to be sure."];
  test("an all-echo run is echo, its backchannel-looking words included", () => {
    expect(
      judgeOverlap("I think it should work", { spoken: reply, voiced: true }),
    ).toEqual({ as: "echo", text: "I think it should work" });
    expect(
      classifyOverlap("think it should work now", {
        spoken: reply,
        voiced: true,
      }),
    ).toBe("echo");
  });

  test("an echo run then one word is still echo, not speech", () => {
    expect(
      classifyOverlap("I think it should work okay", {
        spoken: reply,
        voiced: true,
      }),
    ).toBe("echo");
  });

  test("a backchannel with nothing audible (the gap before the next sentence) is kept, not dropped", () => {
    const { state, actions } = run([{ kind: "final", text: "Yes." }], {
      ...ctx,
      audible: false,
    });
    expect(actions).toEqual([{ kind: "none" }]);
    expect(state.finals).toBe("Yes.");
  });

  test("withoutEchoPrefix leaves the echo run out of a later draft", () => {
    expect(withoutEchoPrefix("Run the tests to be sure. No wait", reply)).toBe(
      "No wait",
    );
    expect(withoutEchoPrefix("Run the tests", reply)).toBe("Run the tests");
    expect(withoutEchoPrefix("No wait", reply)).toBe("No wait");
  });
});
