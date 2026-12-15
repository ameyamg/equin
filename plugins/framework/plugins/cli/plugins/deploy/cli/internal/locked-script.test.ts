/**
 * The root check every deploy script goes through before the box's lock, run
 * in a real shell as the login shell would run it, with `id` and `flock`
 * stubbed on PATH: a login user that is not root is refused with the
 * needs-root line and its own exit status before `flock` runs, and that
 * failure reads as a refusal, never as a fault of our script.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SshFailure } from "@plugins/infra/plugins/ssh/server";
import {
  lockedScriptCommand,
  needsRootMessage,
  NEEDS_ROOT_EXIT,
  NEEDS_ROOT_MARK,
  refusedAsNotRoot,
} from "./locked-script";

const dir = mkdtempSync(join(tmpdir(), "locked-script-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function stubBin(uid: string, user: string): string {
  const bin = mkdtempSync(join(dir, "bin-"));
  writeFileSync(
    join(bin, "id"),
    `#!/bin/sh\nif [ "$1" = -u ]; then echo ${uid}; else echo ${user}; fi\n`,
    { mode: 0o755 },
  );
  writeFileSync(join(bin, "flock"), `#!/bin/sh\necho "flock $*" >&2\n`, {
    mode: 0o755,
  });
  return bin;
}

async function run(uid: string, user: string) {
  const command = lockedScriptCommand("/tmp/equin-converge.sh").join(" ");
  const proc = Bun.spawn(["sh", "-c", command], {
    env: { PATH: `${stubBin(uid, user)}:/usr/bin:/bin` },
    stderr: "pipe",
  });
  const [stderr, code] = await Promise.all([
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, stderr };
}

function failure(exitCode: number, stderr: string): SshFailure {
  return {
    ok: false,
    kind: "command-failed",
    message: "",
    stderr,
    exitCode,
    dial: null,
  };
}

describe("lockedScriptCommand", () => {
  test("a login user that is not root is refused before flock runs", async () => {
    const r = await run("1000", "deployer");
    expect(r.code).toBe(NEEDS_ROOT_EXIT);
    expect(r.stderr).toBe(`${NEEDS_ROOT_MARK} deployer\n`);
    expect(r.stderr).not.toContain("flock");
    expect(refusedAsNotRoot(failure(r.code, r.stderr))).toBe(true);
  });

  test("root runs the script under the box's deploy lock", async () => {
    const r = await run("0", "root");
    expect(r.code).toBe(0);
    expect(r.stderr).toBe(
      "flock -o /run/equin-box.lock bash /tmp/equin-converge.sh\n",
    );
  });
});

describe("refusedAsNotRoot", () => {
  test("a script failing on its own is not the root check", () => {
    // The script's own exit status, even one equal to the check's, without
    // the check's line, stays a fault of the script.
    expect(refusedAsNotRoot(failure(1, "[!!] failed (exit 1)"))).toBe(false);
    expect(refusedAsNotRoot(failure(NEEDS_ROOT_EXIT, "boom"))).toBe(false);
    expect(
      refusedAsNotRoot({
        ...failure(NEEDS_ROOT_EXIT, `${NEEDS_ROOT_MARK} x`),
        kind: "timeout",
      }),
    ).toBe(false);
  });

  test("the refusal says root is needed and names the sshUser", () => {
    expect(needsRootMessage("converge", "deployer")).toBe(
      "converge needs root; the server's sshUser is deployer",
    );
  });
});
