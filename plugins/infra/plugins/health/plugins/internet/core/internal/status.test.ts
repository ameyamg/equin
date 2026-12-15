import { describe, expect, test } from "bun:test";
import {
  UnreachableError,
  unreachableFailure,
} from "@plugins/packages/plugins/unreachable/core";
import { unreachableStatus } from "./status";

describe("unreachableStatus", () => {
  const err = new UnreachableError({
    host: "api.example.com",
    code: "ENOTFOUND",
    at: 1_234,
    cause: new TypeError("getaddrinfo ENOTFOUND"),
  });

  test("a kept failure is the error's own facts", () => {
    expect(unreachableFailure(err)).toEqual({
      kind: "unreachable",
      host: "api.example.com",
      code: "ENOTFOUND",
      at: 1_234,
    });
  });

  test("red by default, caused by the internet at the failure's time", () => {
    expect(
      unreachableStatus(unreachableFailure(err), {
        summary: "Unreachable since 14:02",
      }),
    ).toEqual({
      state: "critical",
      summary: "Unreachable since 14:02",
      title: undefined,
      causedBy: { cause: "internet", at: 1_234 },
    });
  });

  test("amber when the row says so", () => {
    expect(
      unreachableStatus(unreachableFailure(err), {
        summary: "Couldn't check",
        title: "Upstream",
        state: "attention",
      }),
    ).toEqual({
      state: "attention",
      summary: "Couldn't check",
      title: "Upstream",
      causedBy: { cause: "internet", at: 1_234 },
    });
  });
});
