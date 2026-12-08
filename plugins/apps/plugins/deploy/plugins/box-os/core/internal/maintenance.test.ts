/**
 * The on-demand maintenance script, run in a real bash with the box's
 * commands stubbed (`systemctl`, `journalctl`) and its files in a sandbox:
 * which units it starts, in which order, what it reports, and the one
 * outcome line the CLI reads. Then the reboot follower's judge.
 */
import { afterAll, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  BOX_MAINTENANCE_REFUSED_EXIT,
  boxMaintenanceSh,
  judgeRebootProgress,
  parseBoxMaintenanceOutcome,
} from "./maintenance";

const tmp = mkdtempSync(join(tmpdir(), "box-maintain-test-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const BOOT = "0f6c3a52-8f0e-4d0b-9a57-1c2d3e4f5a6b";

interface Box {
  /** apt-get update succeeds (apt-daily writes its stamp). */
  updateOk?: boolean;
  /** unattended-upgrades succeeds (apt-daily-upgrade writes its stamp). */
  upgradeOk?: boolean;
  /** What the upgrade appends to apt's history. */
  installs?: string;
  /** The upgrade leaves /var/run/reboot-required. */
  asksReboot?: boolean;
}

async function maintain(box: Box) {
  const root = mkdtempSync(join(tmp, "box-"));
  for (const d of [
    "var/lib/apt/periodic",
    "var/log/apt",
    "var/log/unattended-upgrades",
    "var/run",
    "proc/sys/kernel/random",
  ])
    mkdirSync(join(root, d), { recursive: true });
  // Today's timer run already happened: every stamp is fresh.
  for (const s of [
    "update-stamp",
    "upgrade-stamp",
    "download-upgradeable-stamp",
  ])
    writeFileSync(join(root, "var/lib/apt/periodic", s), "");
  writeFileSync(join(root, "proc/sys/kernel/random/boot_id"), `${BOOT}\n`);
  writeFileSync(
    join(root, "var/log/apt/history.log"),
    "Start-Date: 2026-12-01  06:00:00\nUpgrade: old:amd64 (1, 2)\nEnd-Date: 2026-12-01  06:00:01\n",
  );
  const periodic = join(root, "var/lib/apt/periodic");
  const script = `systemctl() {
  echo "$*" >> "${root}/systemctl.log"
  case "$*" in
    "start apt-daily.service")
      # apt.systemd.daily: a job runs only when its stamp is missing (or old).
      if [ -e "${periodic}/update-stamp" ]; then echo "SKIPPED-update" >> "${root}/systemctl.log"; fi
      ${box.updateOk === false ? "" : `touch "${periodic}/update-stamp"`} ;;
    "start apt-daily-upgrade.service")
      if [ -e "${periodic}/upgrade-stamp" ]; then echo "SKIPPED-upgrade" >> "${root}/systemctl.log"; fi
      ${
        box.upgradeOk === false
          ? `echo "ERROR dpkg was interrupted" >> "${root}/var/log/unattended-upgrades/unattended-upgrades.log"`
          : `touch "${periodic}/upgrade-stamp"`
      }
      printf '%b' ${JSON.stringify(box.installs ?? "")} >> "${root}/var/log/apt/history.log"
      ${box.asksReboot ? `echo linux-image-6.8.0-140-generic > "${root}/var/run/reboot-required.pkgs"; touch "${root}/var/run/reboot-required"` : ""} ;;
    "show equin-reboot-window.service -p ConditionTimestampMonotonic --value") echo 1234 ;;
  esac
}
journalctl() { echo "journal of $*"; }
uname() { echo 6.8.0-136-generic; }
uptime() { echo 2026-07-31; }
${boxMaintenanceSh(root)}`;
  const proc = Bun.spawn(["bash", "-c", `set -euo pipefail\n${script}`], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  const log = join(root, "systemctl.log");
  return {
    code,
    stdout,
    stderr,
    calls: existsSync(log) ? readFileSync(log, "utf8") : "",
  };
}

describe("boxMaintenanceSh", () => {
  test("runs the box's own units in the timers' order, due even after today's run", async () => {
    const r = await maintain({
      installs:
        "\nStart-Date: 2026-12-08  10:00:00\nUpgrade: libc6:amd64 (2.39-0ubuntu8.5, 2.39-0ubuntu8.6)\nEnd-Date: 2026-12-08  10:00:09\n",
    });
    expect(r.code).toBe(0);
    expect(r.calls).toBe(
      "start apt-daily.service\nstart apt-daily-upgrade.service\n",
    );
    expect(r.stderr).toContain("[ok] package lists refreshed");
    // Only what this run installed, never the log's earlier entries.
    expect(r.stderr).toContain("Upgrade: libc6:amd64");
    expect(r.stderr).not.toContain("old:amd64");
    expect(r.stderr).toContain("[ok] no reboot needed");
    expect(parseBoxMaintenanceOutcome(r.stdout)).toEqual({ kind: "no-reboot" });
  });

  test("says when there was nothing to install", async () => {
    const r = await maintain({});
    expect(r.code).toBe(0);
    expect(r.stderr).toContain("[ok] nothing to install");
  });

  test("an update asking for a reboot starts the window without waiting for it", async () => {
    const r = await maintain({ asksReboot: true });
    expect(r.code).toBe(0);
    expect(r.calls).toContain("start --no-block equin-reboot-window.service\n");
    expect(r.stderr).toContain("linux-image-6.8.0-140-generic");
    expect(parseBoxMaintenanceOutcome(r.stdout)).toEqual({
      kind: "reboot",
      bootId: BOOT,
      conditionBefore: 1234,
    });
  });

  test("a failed list refresh stops before the upgrade, with apt's log", async () => {
    const r = await maintain({ updateOk: false, asksReboot: true });
    // The box's refusal, not a fault of the script: the CLI's exit to refuse on.
    expect(r.code).toBe(BOX_MAINTENANCE_REFUSED_EXIT);
    expect(r.calls).toBe("start apt-daily.service\n");
    expect(r.stderr).toContain("apt-get update did not succeed");
    expect(r.stderr).toContain("journal of -u apt-daily.service");
    expect(r.stdout).toBe("");
  });

  test("a failed upgrade never reboots, and shows unattended-upgrades' own log", async () => {
    const r = await maintain({ upgradeOk: false, asksReboot: true });
    expect(r.code).toBe(BOX_MAINTENANCE_REFUSED_EXIT);
    // The sentence the CLI refuses with is the last line.
    expect(r.stderr.trimEnd().split("\n").at(-1)).toContain(
      "unattended-upgrades did not succeed",
    );
    expect(r.calls).not.toContain("equin-reboot-window");
    expect(r.stderr).toContain("ERROR dpkg was interrupted");
    expect(r.stdout).toBe("");
  });
});

describe("parseBoxMaintenanceOutcome", () => {
  test("refuses an answer without the outcome line", () => {
    expect(() => parseBoxMaintenanceOutcome("")).toThrow(/outcome line/);
    expect(() => parseBoxMaintenanceOutcome("reboot nope 1")).toThrow();
  });
});

describe("judgeRebootProgress", () => {
  const before = { bootId: BOOT, conditionBefore: 1000 };
  const answer = (boot: string, props: Record<string, string>) =>
    [boot, ...Object.entries(props).map(([k, v]) => `${k}=${v}`)].join("\n");

  test("a new boot id is a reboot", () => {
    expect(
      judgeRebootProgress(
        answer("11111111-2222-3333-4444-555555555555", {
          ActiveState: "inactive",
        }),
        before,
      ),
    ).toEqual({ kind: "rebooted" });
  });

  test("a condition checked after the start and false is a skip", () => {
    expect(
      judgeRebootProgress(
        answer(BOOT, {
          ActiveState: "inactive",
          ConditionResult: "no",
          ConditionTimestampMonotonic: "2000",
          Result: "success",
        }),
        before,
      ),
    ).toEqual({ kind: "skipped" });
  });

  test("a false condition from an earlier run is still waiting, not a skip", () => {
    expect(
      judgeRebootProgress(
        answer(BOOT, {
          ActiveState: "inactive",
          ConditionResult: "no",
          ConditionTimestampMonotonic: "1000",
        }),
        before,
      ),
    ).toEqual({ kind: "waiting", state: "inactive" });
  });

  test("activating (waiting for the lock, or shutting down) is waiting", () => {
    expect(
      judgeRebootProgress(
        answer(BOOT, {
          ActiveState: "activating",
          ConditionResult: "yes",
          ConditionTimestampMonotonic: "2000",
        }),
        before,
      ),
    ).toEqual({ kind: "waiting", state: "activating" });
  });

  test("a service killed by the shutdown is the box going down, not a failure", () => {
    expect(
      judgeRebootProgress(
        answer(BOOT, { ActiveState: "failed", Result: "signal" }),
        before,
      ),
    ).toMatchObject({ kind: "waiting" });
  });

  test("a failed service is a failure", () => {
    expect(
      judgeRebootProgress(
        answer(BOOT, { ActiveState: "failed", Result: "exit-code" }),
        before,
      ),
    ).toMatchObject({ kind: "failed" });
  });

  test("an answer with no boot id throws", () => {
    expect(() => judgeRebootProgress("", before)).toThrow(/boot id/);
  });
});
