import { describe, expect, test } from "bun:test";
import {
  formatGenerateImageAnswer,
  readGenerateImageAnswer,
  type GenerateImageAnswer,
} from "./tool-answer";

const answer: GenerateImageAnswer = {
  request: "igr-1796843837-s6a0e8",
  images: [
    {
      id: "img-1796843837-zyzzkr",
      attachment: "/api/attachments/d6771892-dde2-4ce4-8bcb-b38f925e5135",
      file: "/x/d6771892-dde2-4ce4-8bcb-b38f925e5135.jpg",
      width: 1344,
      height: 756,
    },
  ],
  model: "google/gemini-nano-banana-3",
  settings: { size: "landscape", quality: null, count: 1, transparent: false },
  costUsd: 0.0484335,
  monthSpendUsd: 0.236526,
};

describe("generate_image answer", () => {
  test("round-trips", () => {
    expect(readGenerateImageAnswer(formatGenerateImageAnswer(answer))).toEqual({
      kind: "made",
      answer,
    });
  });
  test("reads past the transcript's image placeholders", () => {
    const text = `[Image: source: /tmp/a.jpg][Image: source: /tmp/b.jpg]${formatGenerateImageAnswer(answer)}`;
    expect(readGenerateImageAnswer(text)).toEqual({ kind: "made", answer });
  });
  test("a refusal stays text", () => {
    const text = "Monthly image budget reached (request igr-1-x)";
    expect(readGenerateImageAnswer(text)).toEqual({ kind: "text", text });
  });
});
