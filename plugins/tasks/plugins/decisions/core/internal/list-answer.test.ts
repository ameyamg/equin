import { describe, expect, test } from "bun:test";
import {
  formatDecisionList,
  readDecisionList,
  type ListedDecision,
} from "./list-answer";

const row = (over: Partial<ListedDecision> = {}): ListedDecision => ({
  id: "dec-1795560000-abc123",
  label: "D1",
  state: "decision",
  stateLabel: null,
  question: "Cache the homepage? · for how long",
  outcome: null,
  tab: "answered",
  pendingQuestions: 0,
  lastFromUser: null,
  ...over,
});

describe("list_decisions' answer", () => {
  test("every line reads back as written, its notes apart from the question", () => {
    const text = formatDecisionList(
      [
        row({
          pendingQuestions: 2,
          lastFromUser: { kind: "answer", pick: "A", text: "keep it short" },
        }),
        row({
          id: "dec-1795560000-def456",
          label: "D2",
          state: "other",
          stateLabel: "Watching",
          tab: "answered",
          question: "Deploy at 3?",
        }),
        row({
          id: "dec-1795560000-ghi789",
          label: "D3",
          state: "closed",
          tab: "closed",
          outcome: "Shipped.",
          question: "Ship?",
        }),
      ],
      { hiddenClosed: 4 },
    );
    expect(readDecisionList(text)).toEqual({
      kind: "list",
      hiddenClosed: 4,
      decisions: [
        {
          id: "dec-1795560000-abc123",
          label: "D1",
          state: "decision",
          stateLabel: null,
          where: "Answered",
          question: "Cache the homepage? · for how long",
          notes: [
            "2 questions waiting for your reply",
            'user last picked A: "keep it short"',
          ],
        },
        {
          id: "dec-1795560000-def456",
          label: "D2",
          state: "other",
          stateLabel: "Watching",
          where: "Answered",
          question: "Deploy at 3?",
          notes: [],
        },
        {
          id: "dec-1795560000-ghi789",
          label: "D3",
          state: "closed",
          stateLabel: null,
          where: "Closed",
          question: "Ship?",
          notes: ["outcome: Shipped."],
        },
      ],
    });
  });

  test("no decisions, or only hidden closed ones", () => {
    expect(
      readDecisionList(formatDecisionList([], { hiddenClosed: 0 })),
    ).toEqual({ kind: "list", decisions: [], hiddenClosed: 0 });
    expect(
      readDecisionList(formatDecisionList([], { hiddenClosed: 2 })),
    ).toEqual({ kind: "list", decisions: [], hiddenClosed: 2 });
  });

  test("a refusal stays text", () => {
    const t = "Conversation conv-1 has no task: decisions belong to a task.";
    expect(readDecisionList(t)).toEqual({ kind: "text", text: t });
  });
});
