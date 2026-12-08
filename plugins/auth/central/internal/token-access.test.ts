import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import type { AuthProviderDescriptor } from "@plugins/auth/core";
import type { StoredAccount } from "./token-store";

// A Google-like provider whose token endpoint is unreachable: the refresh's
// fetch rejects the way Bun's does when DNS is down (report-1794655441-55bxvr).
const descriptor = {
  id: "google-test",
  name: "Google",
  kind: "oauth2",
  checkoutAccess: {
    kind: "read-only-scopes",
    readOnlyOf: {
      "https://mail.google.com/": "gmail.readonly",
      "gmail.modify": "gmail.readonly",
      "drive.file": null,
      openid: "openid",
    },
  },
  oauth: {
    tokenUrl: "https://oauth2.googleapis.com/token",
    defaultScopes: ["openid"],
  },
} as unknown as AuthProviderDescriptor;
let provider: AuthProviderDescriptor = descriptor;
const MAIN = { kind: "main" } as const;
const WORKTREE = { kind: "checkout", caller: "att-1" } as const;

let account: StoredAccount;
const patches: Partial<StoredAccount>[] = [];

void mock.module("./registry", () => ({
  getProvider: () => provider,
  listProviders: () => [provider],
}));
void mock.module("./credentials", () => ({
  resolveCredentials: () => Promise.resolve({ clientId: "client" }),
}));
void mock.module("./token-store", () => ({
  getAccount: () => account,
  patchAccount: (_p: string, _a: string, patch: Partial<StoredAccount>) => {
    patches.push(patch);
    account = { ...account, ...patch };
    return Promise.resolve(account);
  },
}));

// Main's answer for a checkout's named write (its account windows).
type Verdict =
  { kind: "allow"; grantId: string } | { kind: "refuse"; why: string };
let liveVerdict: Verdict = { kind: "refuse", why: "no window" };
const liveAsks: {
  caller: string | undefined;
  providerId: string;
  what: string;
}[] = [];
void mock.module("./live-write", () => ({
  askLiveWrite: (args: {
    caller: string | undefined;
    providerId: string;
    what: string;
  }) => {
    liveAsks.push(args);
    return Promise.resolve(liveVerdict);
  },
}));

const { getAccessTokenInternal } = await import("./token-access");
const { clearNarrowedTokens } = await import("./checkout-access");

const realFetch = globalThis.fetch;
const unhandled: unknown[] = [];
const onUnhandled = (reason: unknown): void => {
  unhandled.push(reason);
};

beforeEach(() => {
  provider = descriptor;
  clearNarrowedTokens();
  account = {
    kind: "oauth2",
    accessToken: "stale",
    refreshToken: "refresh",
    expiresAt: Date.now() - 1,
    connectedAt: Date.now() - 1000,
  } as StoredAccount;
  patches.length = 0;
  unhandled.length = 0;
  liveAsks.length = 0;
  liveVerdict = { kind: "refuse", why: "no window" };
  process.on("unhandledRejection", onUnhandled);
  globalThis.fetch = (() => {
    const err = new TypeError(
      "getaddrinfo ENOTFOUND oauth2.googleapis.com",
    ) as TypeError & { code: string };
    err.code = "ENOTFOUND";
    return Promise.reject(err);
  }) as unknown as typeof fetch;
});

afterEach(() => {
  process.off("unhandledRejection", onUnhandled);
  globalThis.fetch = realFetch;
});

/** A real macrotask turn, so a dangling rejection gets reported. */
const settle = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 20));

test("an unreachable token endpoint is a failed result, not an unhandled rejection", async () => {
  const result = await getAccessTokenInternal(
    { providerId: descriptor.id },
    MAIN,
  );
  await settle();

  expect(result).toEqual({
    ok: false,
    message: "getaddrinfo ENOTFOUND oauth2.googleapis.com",
  });
  expect(unhandled).toEqual([]);
  // The failure stays visible on the account, which keeps its grant.
  expect(account.lastRefreshError?.message).toBe(
    "getaddrinfo ENOTFOUND oauth2.googleapis.com",
  );
  expect(account.needsReconsent).toBeUndefined();
});

test("concurrent callers share one refresh, and the next call after a failure refreshes again", async () => {
  const [a, b] = await Promise.all([
    getAccessTokenInternal({ providerId: descriptor.id }, MAIN),
    getAccessTokenInternal({ providerId: descriptor.id }, MAIN),
  ]);
  await settle();
  expect(a.ok).toBe(false);
  expect(b.ok).toBe(false);
  expect(patches).toHaveLength(1);
  expect(unhandled).toEqual([]);

  await getAccessTokenInternal({ providerId: descriptor.id }, MAIN);
  expect(patches).toHaveLength(2);
});

test("a refused token is refreshed even before it expires; an older refused token is not", async () => {
  account = {
    ...account,
    accessToken: "live",
    expiresAt: Date.now() + 3_600_000,
  };

  const older = await getAccessTokenInternal(
    { providerId: descriptor.id, refused: "already-replaced" },
    MAIN,
  );
  expect(older.ok && older.accessToken).toBe("live");
  expect(patches).toHaveLength(0);

  await getAccessTokenInternal(
    { providerId: descriptor.id, refused: "live" },
    MAIN,
  );
  await settle();
  // The refresh ran (and failed here: the token endpoint is unreachable).
  expect(patches).toHaveLength(1);
  expect(unhandled).toEqual([]);
});

// ── A checkout other than main ───────────────────────────────────────────────

/** A token endpoint answering `scope`, recording each request's form body. */
function tokenEndpoint(scope: string | undefined): URLSearchParams[] {
  const bodies: URLSearchParams[] = [];
  globalThis.fetch = ((_url: string, init: { body: string }) => {
    bodies.push(new URLSearchParams(init.body));
    return Promise.resolve(
      new Response(
        JSON.stringify({ access_token: "narrow", expires_in: 3600, scope }),
      ),
    );
  }) as unknown as typeof fetch;
  return bodies;
}

test("a worktree gets a token narrowed to the read-only scope; the stored account is untouched", async () => {
  account = { ...account, scopes: ["gmail.modify", "gmail.readonly"] };
  const bodies = tokenEndpoint("gmail.readonly");

  const result = await getAccessTokenInternal(
    { providerId: descriptor.id, scopes: ["gmail.modify"] },
    WORKTREE,
  );

  expect(result).toMatchObject({
    ok: true,
    accessToken: "narrow",
    scopes: ["gmail.readonly"],
  });
  expect(bodies.map((b) => b.get("scope"))).toEqual(["gmail.readonly"]);
  expect(patches).toEqual([]);

  // Cached: a second ask mints nothing.
  await getAccessTokenInternal(
    { providerId: descriptor.id, scopes: ["gmail.modify"] },
    WORKTREE,
  );
  expect(bodies).toHaveLength(1);
});

test("a worktree whose account never granted the read-only scope is asked to reconnect, nothing minted", async () => {
  account = { ...account, scopes: ["gmail.modify"] };
  const bodies = tokenEndpoint("gmail.readonly");

  const result = await getAccessTokenInternal(
    { providerId: descriptor.id, scopes: ["gmail.modify"] },
    WORKTREE,
  );

  expect(result).toMatchObject({
    ok: false,
    needsConsent: true,
    reason: "missing-scopes",
    missingScopes: ["gmail.readonly"],
  });
  expect(bodies).toEqual([]);
  expect(patches).toEqual([]);
});

test("a narrowed token reported with more scopes than asked is refused", async () => {
  account = { ...account, scopes: ["gmail.modify", "gmail.readonly"] };
  tokenEndpoint("gmail.readonly https://mail.google.com/");

  const result = await getAccessTokenInternal(
    { providerId: descriptor.id, scopes: ["gmail.modify"] },
    WORKTREE,
  );

  expect(result).toMatchObject({ ok: false, code: "checkout-refused" });
  expect(!result.ok && !result.needsConsent && result.message).toContain(
    "https://mail.google.com/",
  );
});

test("a scope with no read-only form is refused to a worktree, and main still gets the account's token", async () => {
  account = {
    ...account,
    scopes: ["drive.file"],
    accessToken: "full",
    expiresAt: Date.now() + 3_600_000,
  };
  const bodies = tokenEndpoint("drive.file");

  const refused = await getAccessTokenInternal(
    { providerId: descriptor.id, scopes: ["drive.file"] },
    WORKTREE,
  );
  expect(refused).toMatchObject({ ok: false, code: "checkout-refused" });
  expect(bodies).toEqual([]);

  const main = await getAccessTokenInternal(
    { providerId: descriptor.id, scopes: ["drive.file"] },
    MAIN,
  );
  expect(main.ok && main.accessToken).toBe("full");
});

test("a static credential is handed to a worktree only when the provider says it cannot write", async () => {
  account = {
    kind: "apikey",
    apiKey: "key",
    identity: { accountId: "a" },
    connectedAt: 0,
  } as StoredAccount;

  provider = {
    ...descriptor,
    kind: "apikey",
    checkoutAccess: { kind: "refused", why: "it purges your edge cache" },
  };
  const refused = await getAccessTokenInternal(
    { providerId: descriptor.id },
    { kind: "checkout", caller: undefined },
  );
  expect(refused).toMatchObject({ ok: false, code: "checkout-refused" });
  expect(!refused.ok && !refused.needsConsent && refused.message).toContain(
    "a caller that named no namespace",
  );
  const main = await getAccessTokenInternal(
    { providerId: descriptor.id },
    MAIN,
  );
  expect(main.ok && main.accessToken).toBe("key");

  provider = {
    ...descriptor,
    kind: "apikey",
    checkoutAccess: { kind: "cannot-write", why: "public data only" },
  };
  const allowed = await getAccessTokenInternal(
    { providerId: descriptor.id },
    WORKTREE,
  );
  expect(allowed.ok && allowed.accessToken).toBe("key");
});

test("a worktree is judged by the read-only scope it gets, not the write scope it asked for", async () => {
  account = { ...account, scopes: ["gmail.readonly"] };
  tokenEndpoint("gmail.readonly");

  const result = await getAccessTokenInternal(
    { providerId: descriptor.id, scopes: ["gmail.modify"] },
    WORKTREE,
  );

  expect(result).toMatchObject({ ok: true, scopes: ["gmail.readonly"] });
});

test("a worktree's named write under an open window gets a token narrowed to its scopes; main is asked once", async () => {
  account = {
    ...account,
    accessToken: "live",
    expiresAt: Date.now() + 3_600_000,
    scopes: ["gmail.modify", "drive.file", "gmail.readonly"],
  };
  const bodies = tokenEndpoint("gmail.modify");
  liveVerdict = { kind: "allow", grantId: "pgr-1" };
  const out = await getAccessTokenInternal(
    {
      providerId: descriptor.id,
      scopes: ["gmail.modify"],
      write: "POST threads.modify 18c",
    },
    WORKTREE,
  );
  // Never the grant's own token (which also carries Drive): one narrowed to
  // the write's scopes, the stored account untouched.
  expect(out).toMatchObject({
    ok: true,
    accessToken: "narrow",
    scopes: ["gmail.modify"],
  });
  expect(bodies.map((b) => b.get("scope"))).toEqual(["gmail.modify"]);
  expect(patches).toHaveLength(0);
  expect(liveAsks).toEqual([
    {
      caller: "att-1",
      providerId: descriptor.id,
      what: "POST threads.modify 18c",
    },
  ]);
});

test("a live write on a static credential is refused before main is asked: the key would outlive the window", async () => {
  provider = {
    ...descriptor,
    kind: "apikey",
    checkoutAccess: { kind: "refused", why: "write-capable" },
  } as unknown as AuthProviderDescriptor;
  account = { kind: "apikey", apiKey: "key" } as StoredAccount;
  liveVerdict = { kind: "allow", grantId: "pgr-1" };
  const out = await getAccessTokenInternal(
    { providerId: descriptor.id, write: "POST x" },
    WORKTREE,
  );
  expect(!out.ok && !out.needsConsent && out.code).toBe("checkout-refused");
  expect(liveAsks).toEqual([]);
});

test("a live write whose scope the grant does not hold as such is refused before main is asked", async () => {
  account = { ...account, scopes: ["https://mail.google.com/"] };
  liveVerdict = { kind: "allow", grantId: "pgr-1" };
  const unnamed = await getAccessTokenInternal(
    { providerId: descriptor.id, write: "POST x" },
    WORKTREE,
  );
  expect(!unnamed.ok && !unnamed.needsConsent && unnamed.code).toBe(
    "checkout-refused",
  );
  const notLiteral = await getAccessTokenInternal(
    { providerId: descriptor.id, scopes: ["gmail.modify"], write: "POST x" },
    WORKTREE,
  );
  expect(notLiteral.ok).toBe(false);
  expect(liveAsks).toEqual([]);
});

test("a worktree's named write without a window is refused with main's reason; nothing minted", async () => {
  account = {
    ...account,
    accessToken: "live",
    expiresAt: Date.now() + 3_600_000,
    scopes: ["gmail.modify"],
  };
  const out = await getAccessTokenInternal(
    { providerId: descriptor.id, scopes: ["gmail.modify"], write: "POST x" },
    WORKTREE,
  );
  expect(out.ok).toBe(false);
  expect(!out.ok && !out.needsConsent && out.code).toBe("checkout-refused");
  expect(!out.ok && !out.needsConsent && out.message).toMatch(/no window/);
  expect(patches).toHaveLength(0);
});

test("a read never asks main; main's own write never asks either", async () => {
  account = {
    ...account,
    accessToken: "live",
    expiresAt: Date.now() + 3_600_000,
  };
  liveVerdict = { kind: "allow", grantId: "pgr-1" };
  await getAccessTokenInternal({ providerId: descriptor.id }, WORKTREE);
  const main = await getAccessTokenInternal(
    { providerId: descriptor.id, write: "POST x" },
    MAIN,
  );
  expect(main.ok && main.accessToken).toBe("live");
  expect(liveAsks).toEqual([]);
});
