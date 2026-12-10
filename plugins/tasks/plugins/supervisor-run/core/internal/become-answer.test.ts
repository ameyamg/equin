import { describe, expect, test } from "bun:test";
import {
  formatBecomeSupervisorAnswer,
  readBecomeSupervisorAnswer,
  type BecomeSupervisorAnswer,
} from "./become-answer";

describe("become_supervisor answer", () => {
  test.each<BecomeSupervisorAnswer>([
    { kind: "switched" },
    { kind: "refused", message: "this is a side chat." },
  ])("round-trips %#", (answer) => {
    expect(
      readBecomeSupervisorAnswer(formatBecomeSupervisorAnswer(answer)),
    ).toEqual(answer);
  });
});
