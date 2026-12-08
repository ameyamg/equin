/**
 * The remote scripts' strict mode, run in a real bash as `runScript` runs one
 * (`bash <path>`): a command that stops the script is named with its step,
 * line and exit status (drun-1796746535-fiyi13 stopped with no line naming
 * it), and an expected failure in a command substitution names nothing.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REMOTE_SCRIPT_SHEBANG } from "@plugins/apps/plugins/deploy/plugins/deployments/core";
import { REMOTE_SCRIPT_STRICT_SH } from "./remote-preamble";

const dir = mkdtempSync(join(tmpdir(), "remote-preamble-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function runScript(
  body: string,
): Promise<{ code: number; stderr: string }> {
  const path = join(dir, `s-${Math.random().toString(36).slice(2)}.sh`);
  writeFileSync(
    path,
    `${REMOTE_SCRIPT_SHEBANG}\n${REMOTE_SCRIPT_STRICT_SH}${body}`,
  );
  const proc = Bun.spawn(["bash", path], { stdout: "pipe", stderr: "pipe" });
  const [stderr, code] = await Promise.all([
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, stderr };
}

describe("REMOTE_SCRIPT_STRICT_SH", () => {
  test("a captured failure inside a function names the step of its call", async () => {
    const r = await runScript(`# ── 1. First.
x="$(grep -q never-there /dev/null)" || true
probe() { local out; out="$(bash -c 'echo refused; exit 2' 2>&1)"; echo after; }
# ── 13. Self-test: no window, no command.
probe
echo unreachable
`);
    expect(r.code).toBe(2);
    expect(r.stderr).not.toContain("unreachable");
    expect(r.stderr).toContain(`[!!] failed (exit 2) at line `);
    expect(r.stderr).toContain(
      `in step "13. Self-test: no window, no command.": out="$(bash -c 'echo refused; exit 2' 2>&1)"`,
    );
    // The expected failure (`|| true`) and its substitution named nothing.
    expect(r.stderr.match(/\[!!\]/g)).toHaveLength(1);
  });

  test("a top-level failure names its own step and keeps its exit status", async () => {
    const r = await runScript(`# ── 2. Top.
false
`);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(`[!!] failed (exit 1) at line `);
    expect(r.stderr).toContain(`in step "2. Top.": false`);
  });

  test("a tolerated failure (set +e, as activate's revert) says nothing; the step drops its header rule", async () => {
    const r = await runScript(`# ── 4. Gate. ──────────────
undo() { set +e; rm /nonexistent-remote-preamble; return 0; }
trap undo EXIT
false
`);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain(`in step "4. Gate.": false`);
    expect(r.stderr.match(/\[!!\]/g)).toHaveLength(1);
  });

  test("a script that succeeds says nothing", async () => {
    const r = await runScript(`# ── 1. Fine.
if ! false; then :; fi
y="$(false || echo ok)"
echo -n
`);
    expect(r).toEqual({ code: 0, stderr: "" });
  });
});
