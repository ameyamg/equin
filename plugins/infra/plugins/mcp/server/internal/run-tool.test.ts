import { describe, expect, test } from "bun:test";
import { createCancellation } from "@plugins/packages/plugins/cancellation/core";
import { z } from "zod";
import {
  requireOwnArgs,
  requiredParams,
  runToolShape,
  waitOnRun,
  type McpRunWait,
} from "./run-tool";

/** A run that ends only when `end` is called, or reports "running" when its wait is aborted. */
function pendingRun(): {
  wait: (runId: string, until: AbortSignal) => Promise<McpRunWait>;
  end: (text: string) => void;
  untils: AbortSignal[];
} {
  const untils: AbortSignal[] = [];
  let finish: ((t: string) => void) | null = null;
  return {
    untils,
    end: (t) => finish?.(t),
    wait: (_runId, until) =>
      new Promise<McpRunWait>((resolve) => {
        untils.push(until);
        finish = (t) => resolve({ kind: "done", answer: t });
        // The contract: `until` may already be aborted when wait is called.
        if (until.aborted) resolve({ kind: "running", text: "halfway" });
        until.addEventListener("abort", () =>
          resolve({ kind: "running", text: "halfway" }),
        );
      }),
  };
}

const textOf = (r: { content: Array<{ type: string; text?: string }> }) =>
  r.content.map((c) => c.text ?? "").join("");

describe("waitOnRun", () => {
  test("a run that ends answers its outcome", async () => {
    const run = pendingRun();
    const retired = createCancellation("test retire");
    const answer = waitOnRun("t", "r1", run.wait, {
      waitMs: 60_000,
      retired: retired.signal,
    });
    run.end("passed");
    expect(textOf(await answer)).toBe("passed");
    expect(run.untils[0]?.aborted).toBe(false);
  });

  test("the backend retired: answers at once that the run goes on, with how to wait again", async () => {
    const run = pendingRun();
    const retired = createCancellation("test retire");
    const answer = waitOnRun("t", "r1", run.wait, {
      waitMs: 60_000,
      retired: retired.signal,
    });
    retired.cancel();
    const t = textOf(await answer);
    expect(t).toContain("switching to new code");
    expect(t).toContain('with runId "r1"');
    expect(t).toContain("halfway");
  });

  test("a backend already retired when the call starts answers at once", async () => {
    const run = pendingRun();
    const retired = createCancellation("test retire");
    retired.cancel();
    const t = textOf(
      await waitOnRun("t", "r1", run.wait, {
        waitMs: 60_000,
        retired: retired.signal,
      }),
    );
    expect(t).toContain("switching to new code");
  });

  test("the call's bound passes: answers still running", async () => {
    const run = pendingRun();
    const retired = createCancellation("test retire");
    const t = textOf(
      await waitOnRun("t", "r1", run.wait, {
        waitMs: 20,
        retired: retired.signal,
      }),
    );
    expect(t).toContain("Still running: run r1, after");
    expect(t).not.toContain("switching");
  });
});

describe("runToolShape / requireOwnArgs", () => {
  const declared = {
    code: z.string().describe("The script."),
    tab: z.string().optional(),
  };

  test("lists every own parameter optional, described as declared, plus runId", () => {
    const json = z.toJSONSchema(z.object(runToolShape("t", declared))) as {
      required?: string[];
      properties: Record<string, { description?: string }>;
    };
    expect(json.required ?? []).toEqual([]);
    expect(json.properties.code?.description).toBe("The script.");
    expect(Object.keys(json.properties)).toEqual(["code", "tab", "runId"]);
  });

  test("a resuming call needs none of them; a starting one must name the required ones", () => {
    const listed = z.object(runToolShape("t", declared));
    expect(listed.safeParse({ runId: "r1" }).success).toBe(true);
    const required = requiredParams({
      ...declared,
      mode: z.string().default("list"),
    });
    expect(required).toEqual(["code"]);
    expect(() => requireOwnArgs("t", required, {})).toThrow(
      /t: missing code .*without runId/,
    );
    expect(requireOwnArgs("t", required, { code: "1" })).toEqual({
      code: "1",
    });
  });

  test("a transform runs once: the listed shape's output is passed on, not parsed again", () => {
    const split = { tags: z.string().transform((s) => s.split(",")) };
    const listed = z.object(runToolShape("t", split));
    const once = listed.parse({ tags: "a,b" });
    expect(requireOwnArgs("t", requiredParams(split), once)).toEqual({
      tags: ["a", "b"],
    });
  });

  test("a tool declaring runId itself is refused", () => {
    expect(() => runToolShape("t", { runId: z.string() })).toThrow(
      /declares "runId" itself/,
    );
  });
});
