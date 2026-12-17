import { describe, expect, test } from "bun:test";
import { runCallSteps } from "./host-call-runs";

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });

describe("runCallSteps", () => {
  test("runs every call in order; a failed one is its step's outcome and the next still runs", async () => {
    const phases: string[] = [];
    const steps = await runCallSteps(
      [
        { tool: "browser_act", args: {} },
        { tool: "browser_javascript", args: {} },
        { tool: "browser_screenshot", args: {} },
      ],
      async (call) => {
        if (call.tool === "browser_act") throw new Error("no element e12");
        return text(call.tool);
      },
      (p) => phases.push(p),
    );
    expect(steps.map((s) => (s.ok ? s.result : s.error))).toEqual([
      "no element e12",
      text("browser_javascript"),
      text("browser_screenshot"),
    ]);
    expect(phases).toEqual([
      "running browser_act (1 of 3)",
      "running browser_javascript (2 of 3)",
      "running browser_screenshot (3 of 3)",
    ]);
  });

  test("a non-Error throw is a bug: it fails the run", () => {
    return expect(
      runCallSteps(
        [{ tool: "browser_tabs", args: {} }],
        () => Promise.reject("boom"),
        () => {},
      ),
    ).rejects.toBe("boom");
  });
});
