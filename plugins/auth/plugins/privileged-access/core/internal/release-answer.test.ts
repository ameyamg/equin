import { describe, expect, test } from "bun:test";
import {
  formatReleaseGrantAnswer,
  readReleaseGrantAnswer,
} from "./release-answer";
import { GRANT_KINDS } from "./records";

describe("release_* tool answer", () => {
  test("every answer reads back as written", () => {
    for (const grantKind of GRANT_KINDS) {
      expect(
        readReleaseGrantAnswer(formatReleaseGrantAnswer(grantKind, [])),
      ).toEqual({ kind: "nothing", grantKind });
      for (const grantIds of [["pgr-1-a"], ["pgr-1-a", "pgr-2-b"]])
        expect(
          readReleaseGrantAnswer(formatReleaseGrantAnswer(grantKind, grantIds)),
        ).toEqual({ kind: "released", grantKind, grantIds });
    }
  });

  test("the texts transcripts already hold read back", () => {
    expect(
      readReleaseGrantAnswer(
        "Handed back: pgr-1796940908-abcdef. Its token no longer writes to main.",
      ),
    ).toEqual({
      kind: "released",
      grantKind: "main.write",
      grantIds: ["pgr-1796940908-abcdef"],
    });
    expect(
      readReleaseGrantAnswer("You hold no box window and no waiting request."),
    ).toEqual({ kind: "nothing", grantKind: "box.window" });
  });

  test("anything else stays text", () => {
    expect(readReleaseGrantAnswer("boom")).toEqual({
      kind: "text",
      text: "boom",
    });
  });
});
