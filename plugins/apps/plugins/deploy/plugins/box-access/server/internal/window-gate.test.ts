/**
 * The box's window verifier, run for real: `window-gate` (python3 + the
 * openssl CLI) against statements signed by a P-256 key made here the way a
 * passkey signs (authenticatorData ‖ sha256(clientDataJSON)), in a scratch
 * state dir. Approved, then tampered, replayed, expired, mis-scoped and
 * unverified windows, each refused by the gate itself.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  boxWindowStatement,
  canonicalJson,
} from "@plugins/auth/plugins/privileged-access/core";
import { REPO_ROOT } from "@plugins/infra/plugins/paths/plugins/repo-root/core";
import { spawnCaptured } from "@plugins/infra/plugins/spawn/core";
import { uvEnv } from "@plugins/infra/plugins/deps/plugins/python/deps";
import { encodeWindowRequest } from "../../core";
import { windowGateScript } from "../../core/internal/window-gate";
import {
  boxApproversFile,
  siteSqlScript,
  windowAccessConvergeSh,
  windowSelfTestSh,
  windowShellScript,
} from "../../core/internal/window-scripts";
import { LEGACY_IDS } from "@plugins/framework/plugins/product-name/core";

const SERVER = "srv-1784718612584-q17b8x";
const CONV = "conv-1796000000-aaaaaa";
const GRANT = "pgr-1796000000-cccccc";
const ORIGIN = "http://equin.localhost:8700";
const RP_ID = "equin.localhost";
const NOW = Date.parse("2026-12-08T10:00:00Z");

let dir: string;
let gatePath: string;
/** A uv-managed interpreter (the box runs its own python3; this machine's is never used). */
let python: string;

/** `uv python <args>`, from the repo root (its mise config picks uv), managed Pythons only. */
async function uvPython(args: string[]) {
  return spawnCaptured(["uv", "python", ...args], {
    cwd: REPO_ROOT,
    env: await uvEnv(),
    timeoutMs: 10 * 60_000,
  });
}

async function managedPython(): Promise<string> {
  let found = await uvPython(["find", "--no-project"]);
  if (found.exitCode !== 0) {
    const install = await uvPython(["install", "--no-bin"]);
    if (install.exitCode !== 0)
      throw new Error(`uv python install failed: ${install.stderr.trim()}`);
    found = await uvPython(["find", "--no-project"]);
  }
  if (found.exitCode !== 0)
    throw new Error(`uv python find failed: ${found.stderr.trim()}`);
  return found.stdout.trim();
}
let primary: CryptoKeyPair;
let recovery: CryptoKeyPair;

const b64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const utf8 = (t: string) => new TextEncoder().encode(t);
const sha256 = async (b: Uint8Array) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(b)));

/** WebCrypto's raw r ‖ s as the DER a passkey returns. */
function rawToDer(raw: Uint8Array): Uint8Array {
  const int = (x: Uint8Array) => {
    let i = 0;
    while (i < x.length - 1 && x[i] === 0) i++;
    let v = x.subarray(i);
    if ((v[0] ?? 0) & 0x80) v = Uint8Array.from([0, ...v]);
    return [0x02, v.length, ...v];
  };
  const body = [...int(raw.subarray(0, 32)), ...int(raw.subarray(32))];
  return Uint8Array.from([0x30, body.length, ...body]);
}

async function spki(key: CryptoKey): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.exportKey("spki", key)));
}

/** A signed window, as the browser's passkey would make it; `over` bends one part. */
async function signed(
  over: {
    tier?: 2 | 3;
    server?: string;
    conv?: string;
    minutes?: number;
    issuedAt?: number;
    key?: CryptoKeyPair;
    credentialId?: string;
    flags?: number;
    tamper?: (statement: string) => string;
  } = {},
): Promise<string> {
  const statement = canonicalJson(
    boxWindowStatement({
      grantId: GRANT,
      conversationId: over.conv ?? CONV,
      taskId: "task-1796000000-bbbbbb",
      reason: "restart the site after a stuck migration",
      minutes: over.minutes ?? 60,
      issuedAt: new Date(over.issuedAt ?? NOW),
      origin: ORIGIN,
      rpId: RP_ID,
      server: over.server ?? SERVER,
      site: "website",
      tier: over.tier ?? 2,
    }),
  );
  const clientDataJSON = utf8(
    JSON.stringify({
      type: "webauthn.get",
      challenge: b64url(await sha256(utf8(statement))),
      origin: ORIGIN,
      crossOrigin: false,
    }),
  );
  const authData = Uint8Array.from([
    ...(await sha256(utf8(RP_ID))),
    over.flags ?? 0x05,
    0,
    0,
    0,
    1,
  ]);
  const toSign = Uint8Array.from([
    ...authData,
    ...(await sha256(clientDataJSON)),
  ]);
  const raw = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      (over.key ?? primary).privateKey,
      toSign,
    ),
  );
  return encodeWindowRequest({
    conversationId: CONV,
    grantId: GRANT,
    command: "systemctl status equin@website",
    auth: {
      statement: over.tamper ? over.tamper(statement) : statement,
      credentialId: over.credentialId ?? "cred-primary",
      clientDataJSON: b64url(clientDataJSON),
      authenticatorData: b64url(authData),
      signature: b64url(rawToDer(raw)),
    },
  });
}

/** The gate's request line for a window-shell request (as window-shell builds it). */
function checkLine(request: string, conv = CONV): string {
  const [, , grant, cmd, auth] = request.split(" ");
  return `check ${conv} ${grant} ${auth} ${cmd}\n`;
}

async function gate(
  tier: 2 | 3,
  stdin: string,
  at: number = NOW + 60_000,
  extra: string[] = [],
): Promise<{ code: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn([python, "-I", gatePath, String(tier), ...extra], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
    env: {
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      WINDOW_GATE_TEST: "1",
      WINDOW_GATE_TEST_NOW: String(Math.floor(at / 1000)),
      WINDOW_GATE_TEST_STATE: join(dir, "windows"),
      WINDOW_GATE_TEST_APPROVERS: join(dir, "approvers"),
      WINDOW_GATE_TEST_BOX_ID: join(dir, "box-id"),
    },
  });
  void proc.stdin.write(stdin);
  void proc.stdin.end();
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, stdout, stderr };
}

function resetState(): void {
  rmSync(join(dir, "windows"), { recursive: true, force: true });
}

beforeAll(async () => {
  python = await managedPython();
  dir = mkdtempSync(join(tmpdir(), "window-gate-test-"));
  gatePath = join(dir, "window-gate");
  writeFileSync(gatePath, windowGateScript());
  writeFileSync(join(dir, "box-id"), `${SERVER}\n`);
  const gen = () =>
    crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
      "sign",
      "verify",
    ]);
  primary = await gen();
  recovery = await gen();
  writeFileSync(
    join(dir, "approvers"),
    boxApproversFile([
      {
        role: "primary",
        rpId: RP_ID,
        credentialId: "cred-primary",
        publicKey: await spki(primary.publicKey),
        label: "This Mac (Touch ID)",
      },
      {
        role: "recovery",
        rpId: RP_ID,
        credentialId: "cred-recovery",
        publicKey: await spki(recovery.publicKey),
        label: "Proton Pass",
      },
    ]),
  );
  mkdirSync(join(dir, "windows"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("window-gate", () => {
  test("an approved window opens, runs again, then closes for good", async () => {
    resetState();
    const req = await signed();
    const first = await gate(2, checkLine(req));
    // The expiry, then the sha256 of the command it journaled (window-shell
    // runs only a command whose own hash matches).
    const sha = new Bun.CryptoHasher("sha256")
      .update("systemctl status equin@website")
      .digest("hex");
    expect(first).toMatchObject({
      code: 0,
      stdout: `ok 2026-12-08T11:00:00Z ${sha}\n`,
    });
    expect(first.stderr).toContain(`window ${GRANT} opened`);
    expect((await gate(2, checkLine(req))).code).toBe(0);
    expect((await gate(2, `close ${GRANT}\n`)).code).toBe(0);
    const replay = await gate(2, checkLine(req));
    expect(replay.code).toBe(3);
    expect(replay.stderr).toContain("no-window: the window");
    expect(replay.stderr).toContain("is closed");
  });

  test("a window closed before its first use never opens (the grant id is a nonce)", async () => {
    resetState();
    expect((await gate(3, `close ${GRANT}\n`)).code).toBe(0);
    const out = await gate(2, checkLine(await signed()));
    expect(out.code).toBe(3);
    expect(out.stderr).toContain("is closed");
  });

  test("the expiry timer's call closes it", async () => {
    resetState();
    const req = await signed();
    expect((await gate(2, checkLine(req))).code).toBe(0);
    expect((await gate(2, "", NOW + 60_000, ["expire", GRANT])).code).toBe(0);
    expect((await gate(2, checkLine(req))).stderr).toContain(
      "closed (expired)",
    );
  });

  const refusals: [string, () => Promise<string>, string, 2 | 3, number?][] = [
    [
      "a tampered statement",
      () =>
        signed({ tamper: (s) => s.replace("stuck", "fine") }).then((r) =>
          checkLine(r),
        ),
      "signed another statement",
      2,
    ],
    [
      "another tier",
      async () => checkLine(await signed({ tier: 3 })),
      "opens tier 3, not 2",
      2,
    ],
    [
      "another server",
      async () => checkLine(await signed({ server: "srv-other" })),
      "another server",
      2,
    ],
    [
      "another conversation",
      async () => checkLine(await signed(), "conv-1796000000-zzzzzz"),
      "another conversation",
      2,
    ],
    [
      "an expired window",
      async () => checkLine(await signed()),
      "ran out",
      2,
      NOW + 61 * 60_000,
    ],
    [
      "a window from the future",
      async () => checkLine(await signed({ issuedAt: NOW + 3_600_000 })),
      "issued in the future",
      2,
    ],
    [
      "a window over 12 h",
      async () => checkLine(await signed({ minutes: 13 * 60 })),
      "longer than 12 h",
      2,
    ],
    [
      "a recovery passkey",
      async () =>
        checkLine(
          await signed({ key: recovery, credentialId: "cred-recovery" }),
        ),
      "recovery passkey",
      2,
    ],
    [
      "an unknown passkey",
      async () => checkLine(await signed({ credentialId: "cred-nobody" })),
      "not one of this box's approvers",
      2,
    ],
    [
      "a signature by another key",
      async () => checkLine(await signed({ key: recovery })),
      "signature does not verify",
      2,
    ],
    [
      "no user verification",
      async () => checkLine(await signed({ flags: 0x01 })),
      "UP and UV",
      2,
    ],
    ["garbage", async () => "check - - - -\n", "not a window request", 2],
    [
      "a command in a second base64 spelling",
      async () => checkLine(await signed()).replace(/ (\S+)\n$/, " $1=\n"),
      "base64",
      2,
    ],
  ];
  for (const [what, line, reason, tier, at] of refusals) {
    test(`refuses ${what}`, async () => {
      resetState();
      const out = await gate(tier, await line(), at);
      expect(out.stdout).toBe("");
      expect(out.code).toBe(3);
      expect(out.stderr).toContain(reason);
    });
  }
});

async function bashSyntax(
  source: string,
): Promise<{ code: number; stderr: string }> {
  const proc = Bun.spawn(["bash", "-n"], { stdin: "pipe", stderr: "pipe" });
  void proc.stdin.write(source);
  void proc.stdin.end();
  const [stderr, code] = await Promise.all([
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, stderr };
}

describe("the window scripts", () => {
  const postgres = { superuser: LEGACY_IDS.pgUser, port: 5433 };
  const key = (c: string) =>
    `ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFakeKeyForTests ${c}`;
  test("window-gate compiles as python3", async () => {
    const proc = Bun.spawn(
      [python, "-I", "-c", "import ast,sys; ast.parse(sys.stdin.read())"],
      {
        stdin: "pipe",
        stderr: "pipe",
      },
    );
    void proc.stdin.write(windowGateScript());
    void proc.stdin.end();
    expect(await proc.exited).toBe(0);
  });
  test("window-shell, site-sql, the converge step and the self-test parse as bash", async () => {
    for (const source of [
      windowShellScript(),
      siteSqlScript({ installRoot: "/srv/equin", postgres }),
      `put() { :; }\nstaged() { :; }\n${windowAccessConvergeSh({
        serverId: SERVER,
        sitePublicKey: key("equin-site-srv-1"),
        rootOpPublicKey: key("equin-root-op-srv-1"),
        rootOpComment: "equin-root-op-srv-1",
        approvers: [],
        installRoot: "/srv/equin",
        postgres,
      })}`,
      windowSelfTestSh({
        sitePublicKey: key("equin-site-srv-1"),
        rootOpPublicKey: key("equin-root-op-srv-1"),
      }),
    ]) {
      expect(await bashSyntax(source)).toEqual({ code: 0, stderr: "" });
    }
  });
  test("root's file keeps every line but the tier-3 one", () => {
    const sh = windowAccessConvergeSh({
      serverId: SERVER,
      sitePublicKey: key("equin-site-srv-1"),
      rootOpPublicKey: key("equin-root-op-srv-1"),
      rootOpComment: "equin-root-op-srv-1",
      approvers: [],
      installRoot: "/srv/equin",
      postgres,
    });
    expect(sh).toContain(
      `'restrict,command="/usr/local/lib/equin/window-shell 3" ${key("equin-root-op-srv-1")}'`,
    );
    expect(sh).toContain(
      `'restrict,command="/usr/local/lib/equin/window-shell 2" ${key("equin-site-srv-1")}'`,
    );
    expect(sh).toContain("grep -v -- ' equin-root-op-srv-1'");
    expect(sh).toContain("NOPASSWD: /usr/local/lib/equin/window-gate 2");
    expect(() =>
      windowAccessConvergeSh({
        serverId: SERVER,
        sitePublicKey: key("equin-site-srv-1"),
        rootOpPublicKey: key("other-comment"),
        rootOpComment: "equin-root-op-srv-1",
        approvers: [],
        installRoot: "/srv/equin",
        postgres,
      }),
    ).toThrow("one-token comment");
  });
});
