import { describe, expect, test } from "bun:test";
import {
  formatAdoptTaskAnswer,
  formatRouteTaskAnswer,
  readAdoptTaskAnswer,
  readRouteTaskAnswer,
} from "./session-tool-answer";

describe("adopt_task / route_task answers", () => {
  test("adopt round-trips", () => {
    for (const a of [
      { taskId: "task-1-a", rootTaskId: "task-2-b", after: [], model: "opus" },
      {
        taskId: "task-1-a",
        rootTaskId: "task-2-b",
        after: ["task-3-c", "task-4-d"],
        model: null,
      },
    ])
      expect(readAdoptTaskAnswer(formatAdoptTaskAnswer(a))).toEqual({
        kind: "adopted",
        ...a,
      });
  });

  test("route round-trips", () => {
    const a = { taskId: "task-1-a", roleId: "srole-1-x" };
    expect(readRouteTaskAnswer(formatRouteTaskAnswer(a))).toEqual({
      kind: "routed",
      ...a,
    });
  });

  test("anything else is a refusal", () => {
    expect(readRouteTaskAnswer("task-1-a is not in your backlog.")).toEqual({
      kind: "refused",
      message: "task-1-a is not in your backlog.",
    });
  });
});
