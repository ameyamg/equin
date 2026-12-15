import { describe, expect, test } from "bun:test";
import { unreachableFailureIn } from "./failure";
import { UnreachableError } from "./unreachable";

describe("unreachableFailureIn", () => {
  const offline = new UnreachableError({
    host: "gmail.googleapis.com",
    code: "ENOTFOUND",
    at: 42,
    cause: new Error("getaddrinfo ENOTFOUND"),
  });

  test("finds a classified failure wrapped by another layer", () => {
    const wrapped = new Error("sync failed", {
      cause: new Error("provider", { cause: offline }),
    });
    expect(unreachableFailureIn(wrapped)).toEqual({
      kind: "unreachable",
      host: "gmail.googleapis.com",
      code: "ENOTFOUND",
      at: 42,
    });
  });

  test("answers null for a chain with no classified failure, or no error", () => {
    expect(
      unreachableFailureIn(new Error("x", { cause: new Error("y") })),
    ).toBeNull();
    expect(unreachableFailureIn("boom")).toBeNull();
  });

  test("stops on a cause cycle", () => {
    const a = new Error("a");
    const b = new Error("b", { cause: a });
    (a as { cause?: unknown }).cause = b;
    expect(unreachableFailureIn(a)).toBeNull();
  });
});
