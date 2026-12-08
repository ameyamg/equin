/**
 * The activate script only ever executes on a remote host, after the flip — so
 * a shell typo in its gate is discovered by a production ship. Checkable here:
 *
 * - `bash -n` parses the generated script.
 * - `SETTLE_GATE_SH` is run in a real bash (`set -euo pipefail`, as on the
 *   host) against a stubbed `curl` answering a scripted sequence of
 *   `/api/health` bodies, asserting its whole decision table.
 */
import { afterAll, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  INSTALL_ROOT,
  REMOTE_SCRIPT_SHEBANG,
  deriveInstall,
} from "@plugins/apps/plugins/deploy/plugins/deployments/core";
import {
  ROOT_ONLY_DIRS_SH,
  SETTLE_GATE_SH,
  activateScript,
} from "./activate-script";
import {
  ACTIVATE_MS,
  READY_ATTEMPTS,
  READY_INTERVAL_SEC,
  SETTLE_DEADLINE_SEC,
} from "./target";

const tmp = mkdtempSync(join(tmpdir(), "activate-script-test-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

async function bash(
  source: string,
  env: Record<string, string> = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn(["bash", "-c", source], {
    cwd: tmp,
    env: { ...process.env, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, stdout, stderr };
}

test("the generated activate script parses", async () => {
  const script = activateScript({
    install: deriveInstall("website"),
    runId: "run-1",
    binaryName: "equin-website",
    loopbackPort: 9100,
  });
  const path = join(tmp, "activate.sh");
  writeFileSync(path, script);
  const r = await bash(`bash -n ${path}`);
  expect(r.stderr).toBe("");
  expect(r.code).toBe(0);
});

test("the ssh deadline outlasts the whole health gate", () => {
  // Otherwise ssh kills the script mid-gate: after the flip, before the revert.
  expect(ACTIVATE_MS / 1000).toBeGreaterThan(
    READY_ATTEMPTS * READY_INTERVAL_SEC + SETTLE_DEADLINE_SEC,
  );
});

describe("SETTLE_GATE_SH", () => {
  let n = 0;
  const health = (startedAt: number, boot?: string) =>
    JSON.stringify({
      ok: true,
      startedAt,
      ...(boot === undefined ? {} : { boot }),
      runId: "run-1",
      composition: "website",
    });

  /**
   * Run the gate for process `incarnation` against `answers` — one `curl` call
   * each, `null` a failed call; past the end the last one repeats. The
   * deadline is generous (`far`) for the cases that end before it; `expires`
   * is 2 s — bash's `SECONDS` counts whole seconds, so a 1 s bound could pass
   * before a second call. The silence window is 1 s or 60 s.
   */
  async function gate(
    answers: (string | null)[],
    opts: { deadline?: "expires" | "far"; silence?: "short" | "long" } = {},
  ) {
    const { deadline = "far", silence = "long" } = opts;
    const dir = join(tmp, `case-${n++}`);
    mkdirSync(join(dir, "bin"), { recursive: true });
    answers.forEach((a, i) => {
      if (a !== null) writeFileSync(join(dir, `answer-${i}`), a);
    });
    const curl = join(dir, "bin", "curl");
    writeFileSync(
      curl,
      `${REMOTE_SCRIPT_SHEBANG}
i="$(cat ${dir}/calls 2>/dev/null || echo 0)"
echo $(( i + 1 )) > ${dir}/calls
[ "$i" -lt ${answers.length - 1} ] || i=${answers.length - 1}
[ -e ${dir}/answer-$i ] || exit 7
cat ${dir}/answer-$i
`,
    );
    chmodSync(curl, 0o755);
    const r = await bash(
      `set -euo pipefail
${SETTLE_GATE_SH}
status=0
settle_gate http://127.0.0.1:9100/api/health 1000 || status=$?
echo "$status|$SETTLE_DETAIL"`,
      {
        PATH: `${join(dir, "bin")}:${process.env.PATH}`,
        SETTLE_DEADLINE_SEC: deadline === "expires" ? "2" : "60",
        SETTLE_SILENCE_SEC: silence === "short" ? "1" : "60",
        SETTLE_INTERVAL_SEC: "0.1",
      },
    );
    expect(r.stderr).toBe("");
    expect(r.code).toBe(0);
    const [status, detail] = r.stdout.trim().split("|");
    return { status: Number(status), detail };
  }

  test("settled: the process that took over reports it", async () => {
    const r = await gate([
      health(1000, "ready"),
      null,
      health(1000, "settled"),
    ]);
    expect(r.status).toBe(0);
  });

  test("died: another process answers in its place", async () => {
    const r = await gate([health(1000, "ready"), null, health(2000, "ready")]);
    expect(r.status).toBe(1);
    expect(r.detail).toContain("startedAt 2000");
  });

  test("a successor that settles is still a death, not a pass", async () => {
    const r = await gate([health(2000, "settled")]);
    expect(r.status).toBe(1);
  });

  test("unproven: the same process still answers, unsettled", async () => {
    const r = await gate([health(1000, "ready")], { deadline: "expires" });
    expect(r.status).toBe(2);
    expect(r.detail).toContain("boot: ready");
  });

  test("a bundle without the boot field is never read as settled", async () => {
    const r = await gate([health(1000)], { deadline: "expires" });
    expect(r.status).toBe(2);
    expect(r.detail).toContain("boot: not reported");
  });

  test("silent: no answer for the silence window when the deadline passes", async () => {
    const r = await gate([null], { deadline: "expires", silence: "short" });
    expect(r.status).toBe(3);
    expect(r.detail).toContain("has not answered");
  });

  test("a missed poll inside the silence window is not a death", async () => {
    const r = await gate([health(1000, "ready"), null], {
      deadline: "expires",
    });
    expect(r.status).toBe(2);
    expect(r.detail).toContain("boot: ready");
  });
});

/**
 * Root's writes into a release never follow a symlink another user planted.
 * The release, releases/ and the install dir must be dirs only root can write
 * (`root_only_dirs`, before any write); a tier-2 window acts as the run user,
 * so a dir it owns is one where it could plant the symlink. Runs the generated
 * script itself, its paths moved under a temp root and `stat` stubbed (this
 * host is not root): the stub answers uid 1001 for the dirs listed as the run
 * user's, root (0) for the rest.
 */
describe("root writes only in dirs the run user cannot write", () => {
  let n = 0;
  const RUN_ID = "run-1";
  const BINARY = "equin-website";

  async function activate(
    setup: (paths: {
      root: string;
      install: string;
      releases: string;
      release: string;
      victim: string;
      runUserOwns: (dir: string) => void;
    }) => void,
  ) {
    const dir = join(tmp, `owned-${n++}`);
    const root = join(dir, "srv");
    const install = join(root, "website");
    const releases = join(install, "releases");
    const release = join(releases, RUN_ID);
    const victim = join(dir, "victim");
    mkdirSync(join(dir, "bin"), { recursive: true });
    mkdirSync(victim);
    writeFileSync(join(victim, "shadow"), "root's secret\n");
    const owned = join(dir, "run-user-owned");
    writeFileSync(owned, "");
    const stat = join(dir, "bin", "stat");
    writeFileSync(
      stat,
      `#!/bin/bash
# stat -c '%u %a' DIR
d="\${@: -1}"
if grep -qxF "$d" ${owned}; then echo "1001 755"; else echo "0 755"; fi
`,
    );
    chmodSync(stat, 0o755);
    setup({
      root,
      install,
      releases,
      release,
      victim,
      runUserOwns: (d) =>
        writeFileSync(owned, `${readFileSync(owned, "utf8")}${d}\n`),
    });
    const script = activateScript({
      install: deriveInstall("website"),
      runId: RUN_ID,
      binaryName: BINARY,
      loopbackPort: 9100,
    }).replaceAll(INSTALL_ROOT, root);
    const path = join(dir, "activate.sh");
    writeFileSync(path, script);
    const r = await bash(`bash ${path}`, {
      PATH: `${join(dir, "bin")}:${process.env.PATH}`,
    });
    return { ...r, victim };
  }

  const victimUntouched = (victim: string) => {
    expect(readFileSync(join(victim, "shadow"), "utf8")).toBe(
      "root's secret\n",
    );
    expect(existsSync(join(victim, "app"))).toBe(false);
    expect(existsSync(join(victim, "extract-dir"))).toBe(false);
  };

  test("a release the run user owns, its extract-dir a planted symlink: refused before any write", async () => {
    const r = await activate(({ release, victim, runUserOwns }) => {
      mkdirSync(release, { recursive: true });
      writeFileSync(join(release, BINARY), "bundle");
      symlinkSync(join(victim, "shadow"), join(release, "extract-dir"));
      runUserOwns(release);
    });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("owned by uid 1001");
    expect(r.stderr).toContain("converge this server first");
    victimUntouched(r.victim);
  });

  test("a release dir that is a symlink to another dir: refused, nothing written there", async () => {
    const r = await activate(({ releases, release, victim }) => {
      mkdirSync(releases, { recursive: true });
      writeFileSync(join(victim, BINARY), "bundle");
      symlinkSync(victim, release);
    });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("not a dir (a symlink, or missing)");
    victimUntouched(r.victim);
  });

  test("releases/ owned by the run user (a box converged before the rule): refused", async () => {
    const r = await activate(({ releases, release, runUserOwns }) => {
      mkdirSync(release, { recursive: true });
      writeFileSync(join(release, BINARY), "bundle");
      runUserOwns(releases);
    });
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("/releases is owned by uid 1001");
  });

  test("root-owned dirs pass the guard (the script then stops at the missing upload)", async () => {
    const r = await activate(({ release }) => {
      mkdirSync(release, { recursive: true });
    });
    expect(r.code).toBe(1);
    expect(r.stderr).not.toContain("converge this server first");
    expect(r.stderr).toContain("the upload did not land");
  });

  test("a group- or world-writable root dir is refused", async () => {
    for (const mode of ["775", "757", "1777"]) {
      const r = await bash(
        `stat() { echo "0 ${mode}"; }
${ROOT_ONLY_DIRS_SH}
root_only_dirs ${tmp} && echo pass || echo refused`,
      );
      expect(r.stdout.trim()).toBe("refused");
    }
    const ok = await bash(
      `stat() { echo "0 755"; }
${ROOT_ONLY_DIRS_SH}
root_only_dirs ${tmp} && echo pass || echo refused`,
    );
    expect(ok.stdout.trim()).toBe("pass");
  });
});
