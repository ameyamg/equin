import { describe, expect, it } from "bun:test";
import { speakableBreak, speakableSentences } from "./speakable";

const all = (md: string) => speakableSentences(md, { closed: true });
const sofar = (md: string) => speakableSentences(md, { closed: false });

const REPLY = `Sure, I'm looking at the build now. It failed on the type check.

## What I found

The relay closes the socket early... so the page **reconnects** and loses the session. See [the report](https://equin.localhost/r/1) for details!

\`\`\`ts
const x = 1. Not said.
\`\`\`

| File | Change |
| --- | --- |
| relay.ts | closes. early |

- [ ] Fix the relay, e.g. keep the socket open.
- Re-run the \`speech\` tests
1. Push it.

Should I <go>implement it</go>? Or <go>file a task</go>?`;

describe("speakableSentences", () => {
  it("says the prose of a reply, one sentence each, markup left out", () => {
    expect(all(REPLY)).toEqual([
      "Sure, I'm looking at the build now.",
      "It failed on the type check.",
      "What I found",
      "The relay closes the socket early... so the page reconnects and loses the session.",
      "See the report for details!",
      "Fix the relay, e.g. keep the socket open.",
      "Re-run the speech tests",
      "Push it.",
      "Should I implement it?",
      "Or file a task?",
    ]);
  });

  it("cuts a long first sentence after its first clause of four words or more", () => {
    expect(
      all("I checked the whole build, and it passed on the first try. Done."),
    ).toEqual([
      "I checked the whole build,",
      "and it passed on the first try.",
      "Done.",
    ]);
    // Only the first sentence: later ones keep their clauses.
    expect(all("Yes. I checked the whole build, and it passed.")).toEqual([
      "Yes.",
      "I checked the whole build, and it passed.",
    ]);
    // A short opening clause is not cut.
    expect(all("Sure, it passed.")).toEqual(["Sure, it passed."]);
    expect(all("There is one problem - the socket reconnects.")).toEqual([
      "There is one problem -",
      "the socket reconnects.",
    ]);
  });

  it("keeps punctuation: an ellipsis, abbreviations, decimals, initials", () => {
    expect(
      all(
        "Well... I think so. It is 3.14 vs. 3.15 per J. Smith! Really?! Yes.",
      ),
    ).toEqual([
      "Well... I think so.",
      "It is 3.14 vs. 3.15 per J. Smith!",
      "Really?!",
      "Yes.",
    ]);
  });

  it("drops what has nothing to say: a bare URL, an image, a rule", () => {
    expect(all("![shot](a.png)\n\n---\n\nhttps://x.y/z\n\nOk.")).toEqual([
      "Ok.",
    ]);
  });

  it("keeps snake_case and strips _emphasis_", () => {
    expect(all("Call _now_ the speech_host. Done.")).toEqual([
      "Call now the speech_host.",
      "Done.",
    ]);
  });

  it("holds back what can still change until the text is closed", () => {
    expect(sofar("It failed. Then I")).toEqual(["It failed."]);
    expect(all("It failed. Then I")).toEqual(["It failed.", "Then I"]);
    // A sentence end needs the whitespace after it (3.14 is not one).
    expect(sofar("It is 3.")).toEqual([]);
    // A paragraph's last line may continue on the next.
    expect(sofar("It failed\n")).toEqual([]);
    expect(sofar("It failed\n\n")).toEqual(["It failed"]);
    // An open code block says nothing, even unclosed.
    expect(sofar("Here.\n```\nnot said. at all. ")).toEqual(["Here."]);
    expect(all("Here.\n```\nnot said. at all. ")).toEqual(["Here."]);
  });

  it("streams: every prefix's sentences are a prefix of the whole's", () => {
    const whole = all(REPLY);
    for (let n = 0; n <= REPLY.length; n++) {
      const part = sofar(REPLY.slice(0, n));
      expect({ n, part }).toEqual({ n, part: whole.slice(0, part.length) });
    }
  });

  it("streams a first clause as soon as it is complete", () => {
    const text = "I checked the whole build, and it passed on the first try.";
    expect(sofar(text.slice(0, 26))).toEqual([]);
    expect(sofar(text.slice(0, 27))).toEqual(["I checked the whole build,"]);
    const whole = all(text);
    for (let n = 0; n <= text.length; n++) {
      const part = sofar(text.slice(0, n));
      expect(part).toEqual(whole.slice(0, part.length));
    }
  });
});

describe("speakableBreak", () => {
  it("tells the short first clause from a sentence", () => {
    const [first, second] = all(
      "I looked at the build log, and the failure is a missing migration.",
    );
    expect(first).toBe("I looked at the build log,");
    expect(speakableBreak(first!)).toBe("clause");
    expect(speakableBreak(second!)).toBe("sentence");
    expect(speakableBreak("Not a full stop either —")).toBe("clause");
    expect(speakableBreak("What I found")).toBe("sentence");
    expect(speakableBreak("Should I push it?")).toBe("sentence");
  });
});
