import { describe, expect, test } from "bun:test";
import { decideAutoBuild } from "./decide";

const onMain = { branch: "main", sha: "b" };

describe("decideAutoBuild", () => {
  test("builds a head never built", () => {
    expect(
      decideAutoBuild({
        buildCommand: "build",
        checkout: onMain,
        latest: null,
      }),
    ).toEqual({ kind: "build", command: "build", sha: "b" });
  });

  test("builds once main moved past the last build", () => {
    expect(
      decideAutoBuild({
        buildCommand: "build",
        checkout: onMain,
        latest: { id: "r1", headSha: "a", finished: true },
      }),
    ).toEqual({ kind: "build", command: "build", sha: "b" });
  });

  test("a head already built (passed or failed) is decided", () => {
    expect(
      decideAutoBuild({
        buildCommand: "build",
        checkout: onMain,
        latest: { id: "r1", headSha: "b", finished: true },
      }).kind,
    ).toBe("idle");
  });

  test("waits out a build in flight, whatever commit it builds", () => {
    expect(
      decideAutoBuild({
        buildCommand: "build",
        checkout: onMain,
        latest: { id: "r1", headSha: "a", finished: false },
      }),
    ).toEqual({ kind: "await", runId: "r1" });
  });

  test("no build command: nothing to do", () => {
    expect(
      decideAutoBuild({ buildCommand: null, checkout: onMain, latest: null })
        .kind,
    ).toBe("idle");
  });

  test("a checkout off main is not built", () => {
    expect(
      decideAutoBuild({
        buildCommand: "build",
        checkout: { branch: "feature", sha: "c" },
        latest: null,
      }),
    ).toEqual({
      kind: "idle",
      reason: "the project's checkout is on feature, not main",
    });
  });
});
