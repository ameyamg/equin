import { describe, expect, test } from "bun:test";
import { inlineChip } from "./inline-registry";
import { draftFromSentTurn } from "./sent-turn";

const stub = () => null;

inlineChip({
  id: "test-sent-only",
  pattern: /<sent-note>[\s\S]*?<\/sent-note>/g,
  surfaces: ["transcript"],
  modelText: "self-describing",
  sentOnly: true,
  component: stub,
});
inlineChip({
  id: "test-kept",
  pattern: /kept-\d+/,
  surfaces: ["transcript"],
  modelText: "self-describing",
  component: stub,
});

describe("draftFromSentTurn", () => {
  test("drops a sent-only chip's token, keeps the words and other chips", () => {
    const draft: string = draftFromSentTurn(
      "Look at kept-12 please\n\n<sent-note>\nthe note\n</sent-note>",
    );
    expect(draft).toBe("Look at kept-12 please");
  });

  test("a turn with no such token comes back as it was", () => {
    const draft: string = draftFromSentTurn("Hello  \n");
    expect(draft).toBe("Hello  \n");
  });
});
