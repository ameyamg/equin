import { describe, expect, test } from "bun:test";
import { boxBaseScript, type BoxBaseOptions } from "./base-script";
import { NO_WINDOW } from "./constants";

const base: BoxBaseOptions = {
  serverId: "srv-1797000000-abcdef",
  serverName: "ms-a2",
  inspectPublicKey:
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFakeKeyForTests equin-inspect-srv-1",
  rootOpPublicKey:
    "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFakeRootKeyForTest equin-root-op-srv-1797000000-abcdef",
  rootOpComment: "equin-root-op-srv-1797000000-abcdef",
  approvers: [
    {
      role: "primary",
      rpId: "equin.localhost",
      credentialId: "Y3JlZA",
      publicKey: "cHVibGlj",
      label: "This Mac (Touch ID)",
    },
  ],
  consumedApproverChanges: [],
  sshPort: 22,
};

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

describe("boxBaseScript (a machine that hosts no site)", () => {
  test("parses as bash", async () => {
    expect(await bashSyntax(boxBaseScript(base))).toEqual({
      code: 0,
      stderr: "",
    });
  });

  test("installs tiers 1 and 3 and nothing of a site, a deploy or the edge", () => {
    const script = boxBaseScript(base);
    for (const present of [
      "/usr/local/lib/equin/inspect-shell",
      "/usr/local/lib/equin/inspect-sandbox",
      "/usr/local/lib/equin/window-gate",
      "/usr/local/lib/equin/window-shell",
      "/etc/equin/box-id",
      "/etc/equin/approvers",
      base.serverId,
      base.rootOpComment,
      `${NO_WINDOW}`,
    ])
      expect(script).toContain(present);
    // No site: no run user, no database role or helper, no tier-2 account, no
    // Caddy, no firewall, no release dir.
    for (const absent of [
      "svc-",
      "$RUN_USER",
      "site-sql",
      // (the gate and window-shell it shares with a site's box still name
      // tier 2's account prefix; nothing here creates one)
      "sudoers.d/equin-site-",
      "/usr/local/lib/equin/inspect-sql",
      "caddy",
      "ufw",
      "psql",
      "$INSTALL_ROOT",
    ])
      expect(script).not.toContain(absent);
  });

  test("refuses before changing anything: every preflight precedes the first write", () => {
    const script = boxBaseScript(base);
    const firstWrite = script.indexOf("\nput() {");
    expect(firstWrite).toBeGreaterThan(0);
    const preflight = script.slice(0, firstWrite);
    for (const refusal of [
      "it runs as root",
      "does not run systemd",
      "cgroup v2",
      'visudo -cqf "$sudoers_main"',
      "/etc/sudoers-rs",
      "cannot read back this machine's sshd configuration",
      "@includedir /etc/sudoers.d",
      "PermitRootLogin no",
      "PubkeyAuthentication no",
    ])
      expect(preflight).toContain(refusal);
    expect(preflight).not.toContain("useradd -");
  });

  test("is not generated without a primary approver, or for a name holding a line break", () => {
    expect(() => boxBaseScript({ ...base, approvers: [] })).toThrow(
      "no primary approver",
    );
    expect(() =>
      boxBaseScript({
        ...base,
        approvers: [{ ...base.approvers[0]!, role: "recovery" }],
      }),
    ).toThrow("no primary approver");
    expect(() => boxBaseScript({ ...base, serverName: "a\nb" })).toThrow(
      "line break",
    );
  });

  test("a hostile server name stays one quoted shell word", async () => {
    const script = boxBaseScript({ ...base, serverName: "x'; rm -rf /; '" });
    expect(script).toContain(`SERVER_NAME='x'\\''; rm -rf /; '\\'''`);
    expect((await bashSyntax(script)).code).toBe(0);
  });
});
