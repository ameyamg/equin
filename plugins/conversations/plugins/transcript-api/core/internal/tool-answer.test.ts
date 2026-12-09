import { describe, expect, test } from "bun:test";
import {
  formatTranscriptPathsAnswer,
  readTranscriptPathsAnswer,
  type TranscriptPathsAnswer,
} from "./tool-answer";

describe("transcript_paths answer", () => {
  const answers: TranscriptPathsAnswer[] = [
    { kind: "paths", paths: ["/a/b.jsonl"] },
    { kind: "paths", paths: ["/a/b.jsonl", "/a/c.jsonl"] },
    { kind: "no-conversation", conversation: "conv-1-x" },
    { kind: "no-transcript", conversation: "conv-1-x" },
  ];
  for (const answer of answers) {
    test(`round-trips ${answer.kind}`, () => {
      expect(
        readTranscriptPathsAnswer(formatTranscriptPathsAnswer(answer)),
      ).toEqual(answer);
    });
  }
  test("anything else stays text", () => {
    expect(readTranscriptPathsAnswer("boom")).toEqual({
      kind: "text",
      text: "boom",
    });
  });
});
