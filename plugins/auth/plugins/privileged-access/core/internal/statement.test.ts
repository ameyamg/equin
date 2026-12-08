import { describe, expect, test } from "bun:test";
import {
  AccountWriteStatementSchema,
  canonicalJson,
  mainWriteStatement,
  windowStatement,
  MainWriteStatementSchema,
  statementTime,
} from "./statement";

describe("canonicalJson", () => {
  test("sorts keys at every depth, no whitespace", () => {
    expect(canonicalJson({ b: 1, a: { d: true, c: ["x", 2] } })).toBe(
      '{"a":{"c":["x",2],"d":true},"b":1}',
    );
  });
  test("refuses floats, null and non-ASCII keys", () => {
    expect(() => canonicalJson({ a: 1.5 })).toThrow(/safe integer/);
    expect(() => canonicalJson({ a: null as unknown as string })).toThrow(
      /no value/,
    );
    expect(() => canonicalJson({ é: "x" })).toThrow(/ASCII/);
  });
  test("escapes strings as JSON does", () => {
    expect(canonicalJson({ r: 'a "q" \n' })).toBe('{"r":"a \\"q\\" \\n"}');
  });
});

describe("mainWriteStatement", () => {
  test("expires minutes after it is issued, scoped to the conversation", () => {
    const s = mainWriteStatement({
      grantId: "pgr-1",
      conversationId: "conv-1",
      taskId: "task-1",
      reason: "fix",
      minutes: 60,
      issuedAt: new Date("2026-12-08T10:00:00.123Z"),
      origin: "http://equin.localhost:8700",
      rpId: "equin.localhost",
    });
    expect(s.issuedAt).toBe("2026-12-08T10:00:00Z");
    expect(s.expiresAt).toBe("2026-12-08T11:00:00Z");
    expect(s.scope).toEqual({
      conversationId: "conv-1",
      notAfter: "2026-12-08T11:00:00Z",
    });
    expect(MainWriteStatementSchema.parse(s)).toEqual(s);
  });
  test("statementTime drops milliseconds", () => {
    expect(statementTime(new Date("2026-01-02T03:04:05.999Z"))).toBe(
      "2026-01-02T03:04:05Z",
    );
  });
});

describe("windowStatement (account.write)", () => {
  test("signs the checkout and the account in its scope", () => {
    const s = windowStatement(
      {
        id: "pgr-1",
        kind: "account.write",
        conversationId: "conv-1",
        taskId: "task-1",
        reason: "r",
        minutes: 60,
        checkout: "att-1",
        providerId: "google",
      },
      new Date("2026-12-08T10:00:00.400Z"),
      { origin: "http://equin.localhost:8700", rpId: "equin.localhost" },
    );
    expect(s.kind).toBe("account.write");
    expect(canonicalJson(s)).toContain(
      '"scope":{"checkout":"att-1","notAfter":"2026-12-08T11:00:00Z","providerId":"google"}',
    );
    expect(AccountWriteStatementSchema.safeParse(s).success).toBe(true);
  });
});
