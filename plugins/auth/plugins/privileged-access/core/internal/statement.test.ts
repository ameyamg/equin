import { describe, expect, test } from "bun:test";
import {
  canonicalJson,
  mainWriteStatement,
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
