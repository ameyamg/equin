import { describe, expect, test } from "bun:test";
import { readAdminKeyCheck } from "./key-check";

describe("readAdminKeyCheck", () => {
  test("an Admin key: its organization's name", () => {
    const body = { id: "4f0c…", type: "organization", name: "Acme" };
    expect(readAdminKeyCheck(200, JSON.stringify(body))).toEqual({
      accountId: "primary",
      displayName: "Anthropic · Acme",
    });
  });

  test("401 and 403 throw in words the setup shows", () => {
    const body = JSON.stringify({
      type: "error",
      error: { type: "authentication_error", message: "invalid x-api-key" },
    });
    expect(() => readAdminKeyCheck(401, body)).toThrow(
      /refused this key \(authentication_error: invalid x-api-key\)/,
    );
    expect(() => readAdminKeyCheck(403, body)).toThrow(/must be an Admin key/);
  });

  test("a server failure, a non-JSON body or another shape throws, never stores", () => {
    expect(() => readAdminKeyCheck(500, "{}")).toThrow(/HTTP 500/);
    expect(() => readAdminKeyCheck(502, "<html/>")).toThrow(/not JSON/);
    expect(() => readAdminKeyCheck(200, JSON.stringify({ id: "x" }))).toThrow(
      /unknown shape/,
    );
  });
});
