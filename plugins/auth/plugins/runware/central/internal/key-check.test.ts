import { describe, expect, test } from "bun:test";
import { readKeyCheck } from "./key-check";

describe("readKeyCheck", () => {
  test("a known key: its workspace name", () => {
    const body = {
      data: [
        {
          taskType: "accountManagement",
          taskUUID: "t",
          operation: "getDetails",
          organizationName: "Acme",
          balance: 12.5,
        },
      ],
    };
    expect(readKeyCheck(200, JSON.stringify(body))).toEqual({
      accountId: "primary",
      displayName: "Runware · Acme",
    });
  });

  test("401 invalidApiKey (recorded live 2026-12-09) is refused in Runware's words", () => {
    const body = {
      errors: [
        {
          code: "invalidApiKey",
          message: "Invalid API key. Get one at https://my.runware.ai/signup",
          parameter: "apiKey",
          type: "string",
          taskType: "authentication",
          connectionDetails: "(rest call)",
          taskUUID: "N/A",
        },
      ],
    };
    expect(() => readKeyCheck(401, JSON.stringify(body))).toThrow(
      /refused this key \(invalidApiKey: Invalid API key\./,
    );
  });

  test("403: a known key without account-read permission is accepted", () => {
    const body = { errors: [{ code: "forbidden", message: "no permission" }] };
    expect(readKeyCheck(403, JSON.stringify(body)).displayName).toBe(
      "Runware API key",
    );
  });

  test("a server failure or a non-JSON body throws, never stores", () => {
    expect(() =>
      readKeyCheck(
        503,
        JSON.stringify({ errors: [{ code: "x", message: "down" }] }),
      ),
    ).toThrow(/HTTP 503/);
    expect(() => readKeyCheck(502, "<html/>")).toThrow(/not JSON/);
    expect(() => readKeyCheck(200, JSON.stringify({ data: [] }))).toThrow(
      /unknown shape/,
    );
  });
});
