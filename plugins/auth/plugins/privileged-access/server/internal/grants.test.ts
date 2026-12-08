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
import {
  conversationIdKind,
  taskIdKind,
  type ConversationId,
} from "@plugins/tasks/plugins/task-ids/core";
import {
  boxWindowStatement,
  canonicalJson,
  mainWriteStatement,
} from "../../core";
import { ApprovalRefused, approveGrant, denyGrant } from "./approve";
import { bootstrapApprover } from "./approvers";
import {
  closeConversationGrants,
  decideMainWrite,
  readBoxWindow,
  readGrant,
  requestGrant,
  requestMainWrite,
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
  const out = await requestMainWrite(tx, {
    conversationId: conv,
    taskId: taskIdKind.parse("task-1796000000-bbbbbb"),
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

  test("a second request answers the first", async () => {
    await worktreeDbScenario(async (tx) => {
      const g = await requested(tx);
      const again = await requestMainWrite(tx, {
        conversationId: g.conversationId,
        taskId: g.taskId,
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
