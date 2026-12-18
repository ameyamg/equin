import { describe, expect, test } from "bun:test";
import {
  AccountWriteStatementSchema,
  ApproversChangeStatementSchema,
  BoxWindowStatementSchema,
  boxWindowStatement,
  grantForStatement,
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

describe("ApproversChangeStatementSchema", () => {
  const change = (over: Record<string, unknown> = {}) => ({
    v: 1,
    kind: "approvers.change",
    uses: "once",
    grantId: `nonce-${"0f".repeat(16)}`,
    issuedAt: "2026-12-08T10:00:00Z",
    expiresAt: "2026-12-08T11:00:00Z",
    origin: "http://equin.localhost:8700",
    rpId: "equin.localhost",
    reason: "add a passkey",
    scope: {
      add: { credentialId: "Ab_-1", publicKey: "MFkw", role: "primary" },
    },
    ...over,
  });
  test("takes only what every box would apply", () => {
    expect(ApproversChangeStatementSchema.safeParse(change()).success).toBe(
      true,
    );
    for (const bad of [
      { grantId: "pgr-1796000000-cccccc" },
      { grantId: `nonce-${"0F".repeat(16)}` },
      { scope: { remove: "has space" } },
      { scope: { remove: "a+b/c=" } },
      {
        scope: {
          add: { credentialId: "a b", publicKey: "MFkw", role: "primary" },
        },
      },
    ])
      expect(
        ApproversChangeStatementSchema.safeParse(change(bad)).success,
      ).toBe(false);
  });
});

describe("boxWindowStatement", () => {
  const base = {
    grantId: "pgr-1",
    conversationId: "conv-1",
    taskId: "task-1",
    reason: "install updates",
    minutes: 30,
    issuedAt: new Date("2026-12-18T10:00:00Z"),
    origin: "http://equin.localhost:8700",
    rpId: "equin.localhost",
    server: "srv-1",
  };
  test("a window about a site signs the site, as before", () => {
    const s = boxWindowStatement({ ...base, site: "website", tier: 3 });
    expect(canonicalJson(s)).toContain(
      '"scope":{"notAfter":"2026-12-18T10:30:00Z","server":"srv-1","site":"website","taskId":"task-1","tier":3}',
    );
    expect(BoxWindowStatementSchema.parse(s)).toEqual(s);
  });
  test("a root window on a server with no site signs no site key", () => {
    const s = boxWindowStatement({ ...base, site: null, tier: 3 });
    expect(canonicalJson(s)).toContain(
      '"scope":{"notAfter":"2026-12-18T10:30:00Z","server":"srv-1","taskId":"task-1","tier":3}',
    );
    expect(BoxWindowStatementSchema.parse(s)).toEqual(s);
  });
  test("tier 2 always names its site", () => {
    expect(() => boxWindowStatement({ ...base, site: null, tier: 2 })).toThrow(
      /names its site/,
    );
    const s = boxWindowStatement({ ...base, site: "website", tier: 2 });
    const { site: _site, ...scope } = s.scope;
    expect(BoxWindowStatementSchema.safeParse({ ...s, scope }).success).toBe(
      false,
    );
    const row = {
      id: "pgr-1",
      kind: "box.window" as const,
      conversationId: "conv-1",
      taskId: "task-1",
      reason: "r",
      minutes: 30,
      boxServerId: "srv-1",
      boxSite: null,
      checkout: null,
      providerId: null,
    };
    expect(() => grantForStatement({ ...row, boxTier: 2 })).toThrow(/tier-2/);
    expect(grantForStatement({ ...row, boxTier: 3 })).toMatchObject({
      server: "srv-1",
      site: null,
      tier: 3,
    });
  });
});
