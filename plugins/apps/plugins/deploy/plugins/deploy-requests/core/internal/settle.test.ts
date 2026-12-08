import { describe, expect, test } from "bun:test";
import { MAX_REQUEST_ATTEMPTS, settleTaken } from "./settle";

const req = { attempts: 1, needSha: "aaaaaaaaaaaa", runId: "drun-1" };

describe("settleTaken", () => {
  test("a run still going keeps the request deploying", () => {
    expect(settleTaken(req, { status: "running" })).toEqual({ kind: "keep" });
  });

  test("a success that holds the commit is live", () => {
    const s = settleTaken(req, {
      status: "succeeded",
      commitSha: "bbbbbbbbbbbbbb",
      holdsNeed: true,
    });
    expect(s.kind).toBe("live");
  });

  test("a success that misses the commit is put back once, then fails", () => {
    const run = {
      status: "succeeded",
      commitSha: "cccccccccccc",
      holdsNeed: false,
    } as const;
    expect(settleTaken(req, run)).toEqual({ kind: "repend" });
    const last = settleTaken({ ...req, attempts: MAX_REQUEST_ATTEMPTS }, run);
    expect(last.kind).toBe("end");
    if (last.kind === "end") expect(last.status).toBe("failed");
  });

  test("a failed or held run ends the request in the run's own words", () => {
    expect(
      settleTaken(req, { status: "failed", message: "ship refused: x" }),
    ).toEqual({ kind: "end", status: "failed", message: "ship refused: x" });
    expect(
      settleTaken(req, { status: "needs-approval", message: "approve S" }),
    ).toEqual({ kind: "end", status: "needs-approval", message: "approve S" });
  });

  test("a vanished run fails the request rather than waiting forever", () => {
    const s = settleTaken(req, { status: "missing" });
    expect(s.kind).toBe("end");
  });
});
