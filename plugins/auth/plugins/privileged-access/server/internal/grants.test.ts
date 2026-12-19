/**
 * Main's write gate against the REAL worktree DB, in rolled-back
 * transactions: a request, an approval (a click before any passkey, a
 * passkey's signature after), the token the gate then admits, and every way a
 * window closes; the watch / enforce decision for a tool with no token.
 *
 * Run: `./equin test plugins/auth/plugins/privileged-access`.
 */
import { describe, expect, test } from "bun:test";
import {
  worktreeDbScenario,
  type DbExecutor,
} from "@plugins/database/plugins/db-test-fixture/plugins/worktree-db/server/testing";
import type { MainWriteAsk } from "@plugins/infra/plugins/endpoints/core";
import { MAIN_WORKTREE_NAME } from "@plugins/infra/plugins/namespace/core";
import {
  conversationIdKind,
  taskIdKind,
  type ConversationId,
} from "@plugins/tasks/plugins/task-ids/core";
import {
  canonicalJson,
  GRANT_REASON_MAX,
  grantForStatement,
  grantTitle,
  statementTime,
  windowStatement,
  type ApproversChangeStatement,
} from "../../core";
import {
  boxWindowStatement,
  mainWriteStatement,
} from "../../core/internal/statement";
import { ApprovalRefused, approveGrant, denyGrant } from "./approve";
import {
  bootstrapApprover,
  changeApprovers,
  listDeliverableApproverChanges,
} from "./approvers";
import {
  closeConversationGrants,
  decideAccountWrite,
  decideMainWrite,
  grantSubject,
  openAccountWindows,
  readBoxWindow,
  readGrant,
  requestGrant,
  setEnforce,
  type GrantAsk,
  type GrantRecord,
} from "./grants";
import { bytesToBase64url, statementChallenge } from "./webauthn";

const SITE = { origin: "http://equin.localhost:8700", rpId: "equin.localhost" };
const NOW = new Date("2026-12-08T10:00:00Z");
const utf8 = (t: string) => new TextEncoder().encode(t);

const ask = (over: Partial<MainWriteAsk> = {}): MainWriteAsk => ({
  method: "POST",
  route: "POST /api/thing",
  path: "/api/thing",
  caller: "tool",
  userAgent: "curl/8",
  grantToken: null,
  at: new Date(NOW.getTime() + 60_000),
  ...over,
});

async function requested(
  tx: DbExecutor,
  conv: ConversationId = conversationIdKind.parse("conv-1796000000-aaaaaa"),
): Promise<GrantRecord> {
  const out = await requestGrant(tx, {
    conversationId: conv,
    taskId: taskIdKind.parse("task-1796000000-bbbbbb"),
    ask: { kind: "main.write" },
    reason: "restore a config the agent removed",
    minutes: 30,
    now: NOW,
  });
  if (out.kind !== "requested") throw new Error(out.kind);
  return out.grant;
}

const statementFor = (g: GrantRecord, issuedAt = NOW) =>
  canonicalJson(
    mainWriteStatement({
      grantId: g.id,
      conversationId: g.conversationId,
      taskId: g.taskId,
      reason: g.reason,
      minutes: g.minutes,
      issuedAt,
      ...SITE,
    }),
  );

/** Approve with a click and capture the delivered token. */
async function openByClick(tx: DbExecutor, g: GrantRecord): Promise<string> {
  let token = "";
  const out = await approveGrant(
    tx,
    g.id,
    { statement: statementFor(g), proof: { kind: "click" } },
    SITE,
    NOW,
    {
      scheduleExpiry: async () => {},
      deliver: async (_g, opened) => {
        if (opened.kind !== "main.write") throw new Error(opened.kind);
        token = opened.token;
        return { kind: "delivered" };
      },
    },
  );
  expect(out.kind).toBe("opened");
  return token;
}

/** A real P-256 passkey, registered as main's first approver. */
async function enrol(tx: DbExecutor) {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const publicKey = bytesToBase64url(
    new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey)),
  );
  const rpHash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", utf8(SITE.rpId)),
  );
  const auth = new Uint8Array(37);
  auth.set(rpHash, 0);
  auth[32] = 0x05;
  await bootstrapApprover(
    tx,
    {
      credentialId: "cred-1",
      publicKey,
      label: "Test Mac",
      clientDataJSON: bytesToBase64url(
        utf8(
          JSON.stringify({
            type: "webauthn.create",
            challenge: "x",
            origin: SITE.origin,
          }),
        ),
      ),
      authenticatorData: bytesToBase64url(auth),
    },
    SITE,
    NOW,
  );
  return async (statement: string) => {
    const clientData = utf8(
      JSON.stringify({
        type: "webauthn.get",
        challenge: await statementChallenge(statement),
        origin: SITE.origin,
      }),
    );
    const signed = new Uint8Array(37 + 32);
    signed.set(auth, 0);
    signed.set(
      new Uint8Array(await crypto.subtle.digest("SHA-256", clientData)),
      37,
    );
    const raw = new Uint8Array(
      await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        pair.privateKey,
        signed,
      ),
    );
    const int = (b: Uint8Array) => {
      let i = 0;
      while (i < 31 && b[i] === 0) i++;
      const v = Array.from(b.subarray(i));
      return (v[0] ?? 0) & 0x80 ? [0, ...v] : v;
    };
    const r = int(raw.subarray(0, 32));
    const s = int(raw.subarray(32));
    const body = [0x02, r.length, ...r, 0x02, s.length, ...s];
    return {
      kind: "passkey" as const,
      credentialId: "cred-1",
      clientDataJSON: bytesToBase64url(clientData),
      authenticatorData: bytesToBase64url(auth),
      signature: bytesToBase64url(new Uint8Array([0x30, body.length, ...body])),
    };
  };
}

const delivered = {
  scheduleExpiry: async () => {},
  deliver: async () => ({ kind: "delivered" as const }),
};

describe("main write gate: no token", () => {
  test("watch mode lists and allows; enforce refuses", async () => {
    await worktreeDbScenario(async (tx) => {
      const seen: unknown[] = [];
      expect(await decideMainWrite(tx, ask(), (e) => seen.push(e))).toEqual({
        kind: "allow",
      });
      expect(seen).toHaveLength(1);
      await setEnforce(tx, true);
      const out = await decideMainWrite(tx, ask(), (e) => seen.push(e));
      expect(out.kind).toBe("refuse");
      expect(seen).toHaveLength(2);
    });
  });
});

describe("main write gate: a window", () => {
  test("request → click approve → the token writes, counted, until released", async () => {
    await worktreeDbScenario(async (tx) => {
      await setEnforce(tx, true);
      const g = await requested(tx);
      const token = await openByClick(tx, g);
      expect(
        await decideMainWrite(tx, ask({ grantToken: token }), () => {}),
      ).toEqual({ kind: "allow" });
      expect((await readGrant(tx, g.id))?.writes).toBe(1);
      expect(
        (await decideMainWrite(tx, ask({ grantToken: "nope" }), () => {})).kind,
      ).toBe("refuse");
      await closeConversationGrants(tx, g.conversationId, "released", NOW);
      const after = await decideMainWrite(
        tx,
        ask({ grantToken: token }),
        () => {},
      );
      expect(after.kind).toBe("refuse");
      expect(after.kind === "refuse" && after.message).toMatch(
        /closed \(released\)/,
      );
    });
  });

  test("an expired window is refused and closed", async () => {
    await worktreeDbScenario(async (tx) => {
      const g = await requested(tx);
      const token = await openByClick(tx, g);
      const late = ask({
        grantToken: token,
        at: new Date(NOW.getTime() + 31 * 60_000),
      });
      expect((await decideMainWrite(tx, late, () => {})).kind).toBe("refuse");
      expect((await readGrant(tx, g.id))?.closeReason).toBe("expired");
    });
  });

  test("a reason longer than one line is refused, saying how long it may be", async () => {
    await worktreeDbScenario(async (tx) => {
      const ask = (reason: string) =>
        requestGrant(tx, {
          conversationId: conversationIdKind.parse("conv-1796000000-aaaaaa"),
          taskId: taskIdKind.parse("task-1796000000-bbbbbb"),
          ask: { kind: "main.write" },
          reason,
          minutes: 30,
          now: NOW,
        });
      const long = await ask("x".repeat(GRANT_REASON_MAX + 1));
      expect(long.kind).toBe("refused");
      expect(long.kind === "refused" && long.message).toContain(
        `at most ${GRANT_REASON_MAX}`,
      );
      expect((await ask("x".repeat(GRANT_REASON_MAX))).kind).toBe("requested");
    });
  });

  test("a second request answers the first", async () => {
    await worktreeDbScenario(async (tx) => {
      const g = await requested(tx);
      const again = await requestGrant(tx, {
        conversationId: g.conversationId,
        taskId: g.taskId,
        ask: { kind: "main.write" },
        reason: "again",
        minutes: undefined,
        now: NOW,
      });
      expect(again.kind === "already" && again.grant.id).toBe(g.id);
    });
  });

  test("a token that could not be delivered closes the window", async () => {
    await worktreeDbScenario(async (tx) => {
      const g = await requested(tx);
      const out = await approveGrant(
        tx,
        g.id,
        { statement: statementFor(g), proof: { kind: "click" } },
        SITE,
        NOW,
        {
          scheduleExpiry: async () => {},
          deliver: async () => ({ kind: "not-delivered", message: "gone" }),
        },
      );
      expect(out.kind).toBe("not-delivered");
      expect((await readGrant(tx, g.id))?.closeReason).toBe("not-delivered");
    });
  });

  test("deny records the note; a denied request cannot be approved", async () => {
    await worktreeDbScenario(async (tx) => {
      const g = await requested(tx);
      expect((await denyGrant(tx, g.id, " not now ", NOW))?.denyNote).toBe(
        "not now",
      );
      const err = await approveGrant(
        tx,
        g.id,
        { statement: statementFor(g), proof: { kind: "click" } },
        SITE,
        NOW,
        delivered,
      ).then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(ApprovalRefused);
    });
  });
});

describe("approval proof", () => {
  test("once a passkey exists a click is refused and its signature opens the window", async () => {
    await worktreeDbScenario(async (tx) => {
      const signer = await enrol(tx);
      const g = await requested(tx);
      const statement = statementFor(g);
      const click = await approveGrant(
        tx,
        g.id,
        { statement, proof: { kind: "click" } },
        SITE,
        NOW,
        delivered,
      ).then(
        () => null,
        (e: unknown) => e,
      );
      expect(click).toBeInstanceOf(ApprovalRefused);
      const out = await approveGrant(
        tx,
        g.id,
        { statement, proof: await signer(statement) },
        SITE,
        NOW,
        delivered,
      );
      expect(out.kind).toBe("opened");
      expect((await readGrant(tx, g.id))?.approval).toBe("passkey");
    });
  });

  test("a statement that is not this request's, or not now, is refused", async () => {
    await worktreeDbScenario(async (tx) => {
      const signer = await enrol(tx);
      const g = await requested(tx);
      const stale = statementFor(g, new Date(NOW.getTime() - 10 * 60_000));
      const tampered = statementFor({ ...g, minutes: 600 });
      for (const statement of [stale, tampered]) {
        const err = await approveGrant(
          tx,
          g.id,
          { statement, proof: await signer(statement) },
          SITE,
          NOW,
          delivered,
        ).then(
          () => null,
          (e: unknown) => e,
        );
        expect(err).toBeInstanceOf(ApprovalRefused);
      }
    });
  });

  test("a second first passkey is refused", async () => {
    await worktreeDbScenario(async (tx) => {
      await enrol(tx);
      const err = await enrol(tx).then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(ApprovalRefused);
    });
  });
});

describe("box windows", () => {
  const conv = conversationIdKind.parse("conv-1796000000-dddddd");
  const box: Extract<GrantAsk, { kind: "box.window" }> = {
    kind: "box.window",
    serverId: "srv-1",
    serverName: "box-one",
    site: "website",
    tier: 2,
  };
  const boxStatement = (g: GrantRecord) =>
    canonicalJson(
      boxWindowStatement({
        grantId: g.id,
        conversationId: g.conversationId,
        taskId: g.taskId,
        reason: g.reason,
        minutes: g.minutes,
        issuedAt: NOW,
        ...SITE,
        server: "srv-1",
        site: "website",
        tier: 2,
      }),
    );
  const ask = (tx: DbExecutor, over: Partial<typeof box> = {}) =>
    requestGrant(tx, {
      conversationId: conv,
      taskId: taskIdKind.parse("task-1796000000-bbbbbb"),
      reason: "restart the site",
      minutes: 30,
      now: NOW,
      ask: { ...box, ...over },
    });

  test("a click never opens one; a passkey does, storing the assertion the box verifies", async () => {
    await worktreeDbScenario(async (tx) => {
      const asked = await ask(tx);
      if (asked.kind !== "requested") throw new Error(asked.kind);
      const g = asked.grant;
      const statement = boxStatement(g);
      // No passkey on main yet: a main window would take a click, a box window never.
      const click = await approveGrant(
        tx,
        g.id,
        { statement, proof: { kind: "click" } },
        SITE,
        NOW,
        delivered,
      ).then(
        () => null,
        (e: unknown) => e,
      );
      expect(click).toBeInstanceOf(ApprovalRefused);
      const signer = await enrol(tx);
      const proof = await signer(statement);
      let opened: unknown = null;
      const out = await approveGrant(
        tx,
        g.id,
        { statement, proof },
        SITE,
        NOW,
        {
          scheduleExpiry: async () => {},
          deliver: async (_g, o) => {
            opened = o;
            return { kind: "delivered" };
          },
        },
      );
      expect(out.kind).toBe("opened");
      expect(opened).toMatchObject({ kind: "box.window" });
      const row = await readGrant(tx, g.id);
      expect(row?.tokenSha256).toBeNull();
      expect(JSON.parse(row?.assertion ?? "{}")).toEqual({
        credentialId: proof.credentialId,
        clientDataJSON: proof.clientDataJSON,
        authenticatorData: proof.authenticatorData,
        signature: proof.signature,
      });
      const w = await readBoxWindow(tx, {
        conversationId: conv,
        serverId: "srv-1",
        site: "website",
        tier: 2,
      });
      expect(w.kind).toBe("open");
      // A window is one site's: the same box's other site is not it.
      expect(
        (
          await readBoxWindow(tx, {
            conversationId: conv,
            serverId: "srv-1",
            site: "blog",
            tier: 2,
          })
        ).kind,
      ).toBe("other");
      expect(
        (
          await readBoxWindow(tx, {
            conversationId: conv,
            serverId: "srv-1",
            site: "website",
            tier: 3,
          })
        ).kind,
      ).toBe("other");
    });
  });

  test("a root window on a server with no site: named by the server, signed without a site; tier 2 still needs its site", async () => {
    await worktreeDbScenario(async (tx) => {
      const refused = await ask(tx, { site: null, tier: 2 });
      expect(refused).toMatchObject({ kind: "refused" });
      if (refused.kind !== "refused") throw new Error(refused.kind);
      expect(refused.message).toContain("name the site");
      const asked = await ask(tx, {
        serverId: "srv-home",
        serverName: "ms-a2",
        site: null,
        tier: 3,
      });
      if (asked.kind !== "requested") throw new Error(asked.kind);
      const g = asked.grant;
      expect(g).toMatchObject({
        boxServerId: "srv-home",
        boxServerName: "ms-a2",
        boxSite: null,
        boxTier: 3,
      });
      expect(grantSubject(g)).toBe("run commands as root on ms-a2 (tier 3)");
      expect(grantTitle(g)).toBe("Tier 3 on ms-a2");
      const built = windowStatement(grantForStatement(g), NOW, SITE);
      if (built.kind !== "box.window") throw new Error(built.kind);
      // No site key at all: a statement holds no null.
      expect(Object.keys(built.scope).sort()).toEqual([
        "notAfter",
        "server",
        "taskId",
        "tier",
      ]);
      const statement = canonicalJson(built);
      const signer = await enrol(tx);
      const out = await approveGrant(
        tx,
        g.id,
        { statement, proof: await signer(statement) },
        SITE,
        NOW,
        delivered,
      );
      expect(out.kind).toBe("opened");
      expect(
        (
          await readBoxWindow(tx, {
            conversationId: conv,
            serverId: "srv-home",
            site: null,
            tier: 3,
          })
        ).kind,
      ).toBe("open");
      // Not a window about a site of that server, nor on another server.
      expect(
        (
          await readBoxWindow(tx, {
            conversationId: conv,
            serverId: "srv-home",
            site: "website",
            tier: 3,
          })
        ).kind,
      ).toBe("other");
      expect(
        (
          await readBoxWindow(tx, {
            conversationId: conv,
            serverId: "srv-1",
            site: null,
            tier: 3,
          })
        ).kind,
      ).toBe("other");
    });
  });

  test("one box window per conversation; a main window beside it; each released by its own kind", async () => {
    await worktreeDbScenario(async (tx) => {
      expect((await ask(tx)).kind).toBe("requested");
      expect((await ask(tx)).kind).toBe("already");
      expect((await ask(tx, { tier: 3 })).kind).toBe("refused");
      expect((await requested(tx, conv)).kind).toBe("main.write");
      const released = await closeConversationGrants(
        tx,
        conv,
        "released",
        NOW,
        "box.window",
      );
      expect(released.map((g) => g.kind)).toEqual(["box.window"]);
      const rest = await closeConversationGrants(
        tx,
        conv,
        "session-ended",
        NOW,
      );
      expect(rest.map((g) => g.kind)).toEqual(["main.write"]);
    });
  });
});

const CHECKOUT = "att-1796000000-cccccc";

async function requestedAccount(
  tx: DbExecutor,
  conv: ConversationId = conversationIdKind.parse("conv-1796000000-aaaaaa"),
): Promise<GrantRecord> {
  const out = await requestGrant(tx, {
    conversationId: conv,
    taskId: taskIdKind.parse("task-1796000000-bbbbbb"),
    ask: { kind: "account.write", checkout: CHECKOUT, providerId: "google" },
    reason: "Done all on 3 Inbox threads, to see the archive reach Gmail",
    minutes: 60,
    now: NOW,
  });
  if (out.kind !== "requested") throw new Error(out.kind);
  return out.grant;
}

const accountStatement = (g: GrantRecord, issuedAt = NOW) =>
  canonicalJson(windowStatement(grantForStatement(g), issuedAt, SITE));

type Signer = Awaited<ReturnType<typeof enrol>>;

async function openAccount(tx: DbExecutor, g: GrantRecord, sign: Signer) {
  const opened: unknown[] = [];
  const statement = accountStatement(g);
  const out = await approveGrant(
    tx,
    g.id,
    { statement, proof: await sign(statement) },
    SITE,
    NOW,
    {
      scheduleExpiry: async () => {},
      deliver: async (_g, o) => {
        opened.push(o);
        return { kind: "delivered" };
      },
    },
  );
  expect(out.kind).toBe("opened");
  // An account window hands nothing out: central asks main by checkout.
  expect(opened).toMatchObject([{ kind: "account.write" }]);
  const row = await readGrant(tx, g.id);
  expect(row?.tokenSha256).toBeNull();
  expect(row?.assertion).not.toBeNull();
}

const write = (
  over: Partial<Parameters<typeof decideAccountWrite>[1]> = {},
) => ({
  checkout: CHECKOUT,
  providerId: "google",
  what: "POST threads.modify 18c0",
  at: new Date(NOW.getTime() + 60_000),
  ...over,
});

describe("account windows (account.write)", () => {
  test("no window: a checkout's write is refused, naming how to ask", async () => {
    await worktreeDbScenario(async (tx) => {
      const out = await decideAccountWrite(tx, write());
      expect(out.answer.kind).toBe("refuse");
      expect(out.answer.kind === "refuse" && out.answer.message).toMatch(
        /request_account_write/,
      );
    });
  });

  test("an open window admits its checkout's writes to its account, each counted and audited", async () => {
    await worktreeDbScenario(async (tx) => {
      const g = await requestedAccount(tx);
      expect((await decideAccountWrite(tx, write())).answer.kind).toBe(
        "refuse",
      );
      await openAccount(tx, g, await enrol(tx));
      const out = await decideAccountWrite(tx, write());
      expect(out.answer).toMatchObject({ kind: "allow", grantId: g.id });
      expect((await readGrant(tx, g.id))?.writes).toBe(1);
      // Another checkout, another account: not this window.
      for (const other of [
        write({ checkout: "att-1796000000-dddddd" }),
        write({ providerId: "notion" }),
      ])
        expect((await decideAccountWrite(tx, other)).answer.kind).toBe(
          "refuse",
        );
      expect((await readGrant(tx, g.id))?.writes).toBe(1);
      const listed = await openAccountWindows(tx, CHECKOUT, NOW);
      expect(listed.windows.map((w) => [w.grantId, w.writes])).toEqual([
        [g.id, 1],
      ]);
      // A main.write token lookup never finds an account window.
      expect(
        (await decideMainWrite(tx, ask({ grantToken: "" }), () => {})).kind,
      ).toBe("refuse");
    });
  });

  test("released, expired: refused again", async () => {
    await worktreeDbScenario(async (tx) => {
      const sign = await enrol(tx);
      const g = await requestedAccount(tx);
      await openAccount(tx, g, sign);
      const late = await decideAccountWrite(
        tx,
        write({ at: new Date(NOW.getTime() + 61 * 60_000) }),
      );
      expect(late.answer.kind).toBe("refuse");
      expect(late.changed?.closeReason).toBe("expired");

      const g2 = await requestedAccount(
        tx,
        conversationIdKind.parse("conv-1796000000-eeeeee"),
      );
      await openAccount(tx, g2, sign);
      const closed = await closeConversationGrants(
        tx,
        g2.conversationId,
        "released",
        NOW,
        "account.write",
      );
      expect(closed.map((c) => c.id)).toEqual([g2.id]);
      expect((await decideAccountWrite(tx, write())).answer.kind).toBe(
        "refuse",
      );
      expect((await openAccountWindows(tx, CHECKOUT, NOW)).windows).toEqual([]);
    });
  });

  test("a conversation holds one main window and one account window; a release closes only its kind", async () => {
    await worktreeDbScenario(async (tx) => {
      const main = await requested(tx);
      const account = await requestedAccount(tx);
      expect(account.id).not.toBe(main.id);
      await closeConversationGrants(
        tx,
        main.conversationId,
        "released",
        NOW,
        "account.write",
      );
      expect((await readGrant(tx, main.id))?.state).toBe("requested");
      expect((await readGrant(tx, account.id))?.state).toBe("closed");
    });
  });

  test("a click never opens one", async () => {
    await worktreeDbScenario(async (tx) => {
      const g = await requestedAccount(tx);
      const err = await approveGrant(
        tx,
        g.id,
        { statement: accountStatement(g), proof: { kind: "click" } },
        SITE,
        NOW,
        delivered,
      ).then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(ApprovalRefused);
      expect((await readGrant(tx, g.id))?.state).toBe("requested");
    });
  });

  test("a statement for another kind, checkout or account is refused", async () => {
    await worktreeDbScenario(async (tx) => {
      const sign = await enrol(tx);
      const g = await requestedAccount(tx);
      const scoped = grantForStatement(g);
      if (scoped.kind !== "account.write") throw new Error(scoped.kind);
      const wrong = [
        canonicalJson(
          mainWriteStatement({
            grantId: g.id,
            conversationId: g.conversationId,
            taskId: g.taskId,
            reason: g.reason,
            minutes: g.minutes,
            issuedAt: NOW,
            ...SITE,
          }),
        ),
        canonicalJson(
          windowStatement(
            { ...scoped, checkout: "att-1796000000-dddddd" },
            NOW,
            SITE,
          ),
        ),
        canonicalJson(
          windowStatement({ ...scoped, providerId: "notion" }, NOW, SITE),
        ),
      ];
      for (const statement of wrong) {
        const err = await approveGrant(
          tx,
          g.id,
          { statement, proof: await sign(statement) },
          SITE,
          NOW,
          delivered,
        ).then(
          () => null,
          (e: unknown) => e,
        );
        expect(err).toBeInstanceOf(ApprovalRefused);
      }
    });
  });

  test("main is no checkout an account window opens for", async () => {
    await worktreeDbScenario(async (tx) => {
      const out = await requestGrant(tx, {
        conversationId: conversationIdKind.parse("conv-1796000000-aaaaaa"),
        taskId: taskIdKind.parse("task-1796000000-bbbbbb"),
        ask: {
          kind: "account.write",
          checkout: MAIN_WORKTREE_NAME,
          providerId: "google",
        },
        reason: "x",
        minutes: undefined,
        now: NOW,
      });
      expect(out.kind).toBe("refused");
    });
  });
});

describe("approver changes", () => {
  /** A second passkey's registration, and the approvers.change adding it. */
  async function addition(
    ttlMs: number,
    over: { nonce?: string; issuedAt?: Date; credentialId?: string } = {},
  ) {
    const pair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    );
    const publicKey = bytesToBase64url(
      new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey)),
    );
    const auth = new Uint8Array(37);
    auth.set(
      new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(SITE.rpId))),
      0,
    );
    auth[32] = 0x05;
    const statement: ApproversChangeStatement = {
      v: 1,
      kind: "approvers.change",
      uses: "once",
      grantId: over.nonce ?? `nonce-${"ab".repeat(16)}`,
      issuedAt: statementTime(over.issuedAt ?? NOW),
      expiresAt: statementTime(
        new Date((over.issuedAt ?? NOW).getTime() + ttlMs),
      ),
      ...SITE,
      reason: "add the recovery passkey",
      scope: {
        add: {
          credentialId: over.credentialId ?? "cred-2",
          publicKey,
          role: "recovery",
        },
      },
    };
    return {
      statement: canonicalJson(statement),
      added: {
        label: "Proton Pass",
        clientDataJSON: bytesToBase64url(
          utf8(
            JSON.stringify({
              type: "webauthn.create",
              challenge: "x",
              origin: SITE.origin,
            }),
          ),
        ),
        authenticatorData: bytesToBase64url(auth),
      },
    };
  }

  test("an applied change is stored as signed, for the boxes, until it expires", async () => {
    await worktreeDbScenario(async (tx) => {
      const sign = await enrol(tx);
      const { statement, added } = await addition(60 * 60_000);
      const proof = await sign(statement);
      await changeApprovers(tx, { statement, added, proof }, SITE, NOW);
      const deliverable = await listDeliverableApproverChanges(tx, NOW);
      expect(deliverable).toEqual([
        {
          nonce: `nonce-${"ab".repeat(16)}`,
          issuedAt: NOW,
          expiresAt: new Date(NOW.getTime() + 60 * 60_000),
          auth: {
            statement,
            credentialId: proof.credentialId,
            clientDataJSON: proof.clientDataJSON,
            authenticatorData: proof.authenticatorData,
            signature: proof.signature,
          },
        },
      ]);
      expect(
        await listDeliverableApproverChanges(
          tx,
          new Date(NOW.getTime() + 60 * 60_000),
        ),
      ).toEqual([]);
    });
  });

  test("a change valid longer than a box would take is refused", async () => {
    await worktreeDbScenario(async (tx) => {
      const sign = await enrol(tx);
      const { statement, added } = await addition(2 * 60 * 60_000);
      const err = await changeApprovers(
        tx,
        { statement, added, proof: await sign(statement) },
        SITE,
        NOW,
      ).then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(ApprovalRefused);
      expect((err as Error).message).toContain("valid longer than 60 min");
    });
  });

  const refusal = (p: Promise<void>) =>
    p.then(
      () => null,
      (e: unknown) => e,
    );

  test("a change signed before one already applied is refused (the boxes apply in issue order)", async () => {
    await worktreeDbScenario(async (tx) => {
      const sign = await enrol(tx);
      const later = await addition(60 * 60_000, {
        issuedAt: new Date(NOW.getTime() + 60_000),
      });
      await changeApprovers(
        tx,
        { ...later, proof: await sign(later.statement) },
        SITE,
        new Date(NOW.getTime() + 60_000),
      );
      const earlier = await addition(60 * 60_000, {
        nonce: `nonce-${"cd".repeat(16)}`,
        credentialId: "cred-3",
      });
      const err = await refusal(
        changeApprovers(
          tx,
          { ...earlier, proof: await sign(earlier.statement) },
          SITE,
          new Date(NOW.getTime() + 60_000),
        ),
      );
      expect(err).toBeInstanceOf(ApprovalRefused);
      expect((err as Error).message).toContain("check this computer's clock");
    });
  });

  test("adding a passkey main already holds is refused", async () => {
    await worktreeDbScenario(async (tx) => {
      const sign = await enrol(tx);
      const dup = await addition(60 * 60_000, { credentialId: "cred-1" });
      const err = await refusal(
        changeApprovers(
          tx,
          { ...dup, proof: await sign(dup.statement) },
          SITE,
          NOW,
        ),
      );
      expect(err).toBeInstanceOf(ApprovalRefused);
      expect((err as Error).message).toContain("already an approver");
    });
  });
});
