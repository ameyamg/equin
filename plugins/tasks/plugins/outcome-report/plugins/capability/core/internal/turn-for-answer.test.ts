import { describe, expect, test } from "bun:test";
import {
  formatTurnForAnswer,
  readTurnForAnswer,
  type TurnForAnswer,
} from "./turn-for-answer";

describe("turn_for answer", () => {
  test.each<TurnForAnswer>([
    { kind: "noted", to: "user" },
    { kind: "noted", to: "supervisor" },
    { kind: "not-recorded" },
  ])("round-trips %#", (answer) => {
    expect(readTurnForAnswer(formatTurnForAnswer(answer))).toEqual(answer);
  });
});
