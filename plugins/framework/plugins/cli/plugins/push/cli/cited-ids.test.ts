import { describe, expect, test } from "bun:test";
import { citedIdsOf, unknownCitedIdsMessage } from "./cited-ids";

describe("citedIdsOf", () => {
  test("reads every cited kind, once each, in reading order", () => {
    const message =
      "fix(x): y. Asked by the user (task-1797255718-wmaxb1's parent design session, " +
      "task-1797255718-wmaxb1); report-1797256184-kovjz2, dec-1796962307-bs1zoy, " +
      "conv-1797255861-i654om and att-1797255861-wx0sf4.";
    expect(citedIdsOf(message)).toEqual([
      "task-1797255718-wmaxb1",
      "dec-1796962307-bs1zoy",
      "att-1797255861-wx0sf4",
    ]);
  });

  test("ignores ids in paths, other kinds and the claude- alias", () => {
    const message =
      "see worktrees/att-1797255861-wx0sf4/logs, ba-1797255861-abcdef, claude-1797255861-wx0s";
    expect(citedIdsOf(message)).toEqual([]);
  });
});

describe("unknownCitedIdsMessage", () => {
  test("names the unknown ids and this push's own, stamped ones", () => {
    const text = unknownCitedIdsMessage(["task-1797255718-wx0sf4"], {
      taskId: "task-1797255718-wmaxb1",
      attemptId: "att-1797255861-wx0sf4",
      conversationId: null,
    });
    expect(text).toContain("task-1797255718-wx0sf4");
    expect(text).toContain("task-1797255718-wmaxb1  (stamped as Equin-Task)");
    expect(text).toContain("att-1797255861-wx0sf4  (stamped as Equin-Attempt)");
    expect(text).not.toContain("Equin-Conversation");
  });
});

describe("citedIdsOf, quoting", () => {
  test("an id in a code span is a quote, not a citation", () => {
    const message =
      "`task-1797255718-wx0sf4` never existed; ``att-1797255861-zzzzzz`` either. Asked in task-1797255718-wmaxb1.";
    expect(citedIdsOf(message)).toEqual(["task-1797255718-wmaxb1"]);
  });

  test("reports and conversations are not checked (their rows are swept)", () => {
    expect(
      citedIdsOf("report-1797256184-kovjz2 and conv-1797255861-i654om"),
    ).toEqual([]);
  });
});
