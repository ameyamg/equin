/**
 * The converge steps box-os owns, run in a real bash with the box's commands
 * stubbed (`put`, `staged`, `systemctl`, `pro`, `apt-get`): what they write,
 * what they call, and that an unchanged box is left alone.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  BOX_DEPLOY_LOCK,
  BOX_REBOOT_WINDOW_PERIOD_MS,
  rebootWindowCalendar,
  rebootWindowConvergeSh,
  rebootWindowServiceUnit,
  rebootWindowTimerUnit,
} from "./reboot-window";
import { UBUNTU_PRO_TOKEN, ubuntuProConvergeSh } from "./ubuntu-pro";
import { BOX_OS_THRESHOLDS } from "./verdict";

const tmp = mkdtempSync(join(tmpdir(), "box-maintenance-test-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

async function bash(source: string) {
  const proc = Bun.spawn(["bash", "-c", source], {
    cwd: tmp,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, out: stdout + stderr };
}

const read = (dir: string, name: string) =>
  existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : "";

describe("the reboot window", () => {
  test("is a weekly calendar in UTC, and the OS row allows one window and a day", () => {
    expect(rebootWindowCalendar()).toBe("Sun *-*-* 03:00:00 UTC");
    expect(BOX_OS_THRESHOLDS.rebootAttentionMs).toBe(
      BOX_REBOOT_WINDOW_PERIOD_MS + 24 * 60 * 60 * 1000,
    );
  });

  test("reboots only when asked, after apt, under the deploy lock it keeps till shutdown", () => {
    const unit = rebootWindowServiceUnit();
    expect(unit).toContain("ConditionPathExists=/var/run/reboot-required\n");
    expect(unit).toContain(
      "After=apt-daily.service apt-daily-upgrade.service\n",
    );
    expect(unit).toContain(
      `ExecStart=flock ${BOX_DEPLOY_LOCK} sh -c 'systemctl reboot && exec sleep infinity'\n`,
    );
  });

  test("the timer fires at the window only — never randomised, never caught up", () => {
    const timer = rebootWindowTimerUnit();
    expect(timer).toContain(`OnCalendar=${rebootWindowCalendar()}\n`);
    expect(timer).toContain("RandomizedDelaySec=0\n");
    expect(timer).toContain("Persistent=false\n");
  });

  async function runWindow(opts: { changed: boolean; on: boolean }) {
    const dir = mkdtempSync(join(tmp, "window-"));
    const result = await bash(`set -euo pipefail
staged() { printf '%s/%s' "${dir}" "$(printf '%s' "$1" | tr '/' '%')"; }
put() { ${opts.changed ? "return 0" : "return 1"}; }
systemctl() {
  echo "$*" >> "${dir}/systemctl.log"
  case "$1" in is-enabled|is-active) ${opts.on ? "return 0" : "return 1"} ;; esac
}
${rebootWindowConvergeSh()}`);
    return { result, dir, calls: read(dir, "systemctl.log") };
  }

  test("changed units are reloaded and the timer restarted — never the reboot service", async () => {
    const { result, dir, calls } = await runWindow({ changed: true, on: true });
    expect(result.code).toBe(0);
    expect(calls).toBe(
      "daemon-reload\nenable equin-reboot-window.timer\nrestart equin-reboot-window.timer\n",
    );
    expect(read(dir, "%etc%systemd%system%equin-reboot-window.timer")).toBe(
      rebootWindowTimerUnit(),
    );
    expect(read(dir, "%etc%systemd%system%equin-reboot-window.service")).toBe(
      rebootWindowServiceUnit(),
    );
  });

  test("an unchanged box says [=] and only reads", async () => {
    const { result, calls } = await runWindow({ changed: false, on: true });
    expect(result.code).toBe(0);
    expect(result.out).toContain("[=] reboot window");
    expect(calls).not.toMatch(/^(daemon-reload$|restart |enable )/m);
  });

  test("a timer found off is turned back on", async () => {
    const { calls } = await runWindow({ changed: false, on: false });
    expect(calls).toContain("enable --now equin-reboot-window.timer");
  });
});

describe("Ubuntu Pro", () => {
  test("is a box secret, optional", () => {
    expect(UBUNTU_PRO_TOKEN.target).toBe("box");
    expect(UBUNTU_PRO_TOKEN.optional).toBe(true);
  });

  const TOKEN = "C1aBcDeFgHiJkLmNoPqRsTuVwXyZ";
  const attachedAnswer = (v: boolean) =>
    `{"_schema_version": "v1", "data": {"attributes": {"contract_remaining_days": 1, "contract_status": "active", "is_attached": ${v}, "is_attached_and_contract_valid": ${v}}, "meta": {"environment_vars": []}, "type": "IsAttached"}, "errors": [], "result": "success", "version": "37", "warnings": []}`;
  const servicesAnswer = (names: string[]) =>
    `{"_schema_version": "v1", "data": {"attributes": {"enabled_services": [${names
      .map(
        (n) =>
          `{"name": "${n}", "variant_enabled": false, "variant_name": null}`,
      )
      .join(
        ", ",
      )}]}, "meta": {"environment_vars": []}, "type": "EnabledServices"}, "errors": [], "result": "success", "version": "37", "warnings": []}`;

  async function runPro(opts: {
    keys: string;
    attached?: boolean;
    services?: string[];
    isAttachedAnswer?: string;
    /** What `pro attach` does: attach (exit 0), attach yet exit 1, or refuse. */
    attach?: "ok" | "attached-but-failed" | "refused";
    enableFails?: boolean;
  }) {
    const dir = mkdtempSync(join(tmp, "pro-"));
    const services = servicesAnswer(opts.services ?? []);
    const attach = opts.attach ?? "ok";
    const result = await bash(`set -euo pipefail
BOX_SECRET_KEYS='${opts.keys}'
${opts.attached === true ? `touch "${dir}/attached"` : ""}
secret_value() { [ "$1" = ${UBUNTU_PRO_TOKEN.key} ] && printf '%s' '${TOKEN}'; }
apt-get() { echo "apt-get $*" >> "${dir}/calls.log"; }
pro() {
  echo "pro $*" >> "${dir}/calls.log"
  case "$1 \${2:-}" in
    "api u.pro.status.is_attached.v1")
      ${
        opts.isAttachedAnswer !== undefined
          ? `printf '%s\\n' '${opts.isAttachedAnswer}'`
          : `if [ -e "${dir}/attached" ]; then printf '%s\\n' '${attachedAnswer(true)}'; else printf '%s\\n' '${attachedAnswer(false)}'; fi`
      } ;;
    "api u.pro.status.enabled_services.v1") printf '%s\\n' '${services}' ;;
    "attach --attach-config")
      cat > "${dir}/attach-config"
      ${attach === "refused" ? "return 1" : `touch "${dir}/attached"`}
      ${attach === "attached-but-failed" ? "return 1" : ""} ;;
    "enable livepatch") ${opts.enableFails === true ? "return 1" : ":"} ;;
  esac
}
${ubuntuProConvergeSh()}`);
    return {
      result,
      calls: read(dir, "calls.log"),
      attachConfig: read(dir, "attach-config"),
    };
  }

  test("no token: nothing about Pro is touched", async () => {
    const { result, calls } = await runPro({ keys: "" });
    expect(result.code).toBe(0);
    expect(calls).toBe("");
    expect(result.out).toContain("no token given");
  });

  test("a token attaches through stdin — never argv — and turns Livepatch on", async () => {
    const { result, calls, attachConfig } = await runPro({
      keys: "UBUNTU_PRO_TOKEN",
      attached: false,
      services: ["esm-apps", "esm-infra"],
    });
    expect(result.code).toBe(0);
    expect(attachConfig).toBe(`token: ${TOKEN}\n`);
    expect(calls).not.toContain(TOKEN);
    expect(calls).toContain("pro attach --attach-config /dev/stdin\n");
    expect(calls).toContain("pro enable livepatch --assume-yes\n");
  });

  test("an attached box with Livepatch on is left alone", async () => {
    const { result, calls } = await runPro({
      keys: "UBUNTU_PRO_TOKEN",
      attached: true,
      services: ["esm-apps", "livepatch"],
    });
    expect(result.code).toBe(0);
    expect(calls).not.toMatch(/attach --|pro enable/);
    expect(result.out).toContain("[=] Ubuntu Pro attached");
    expect(result.out).toContain("[=] Livepatch on");
  });

  test("an attach that attached but exited non-zero carries on", async () => {
    const { result } = await runPro({
      keys: "UBUNTU_PRO_TOKEN",
      attach: "attached-but-failed",
      services: ["livepatch"],
    });
    expect(result.code).toBe(0);
    expect(result.out).toContain("a default service did not turn on");
  });

  test("a token that does not attach stops the converge, naming where to fix it", async () => {
    const { result } = await runPro({
      keys: "UBUNTU_PRO_TOKEN",
      attach: "refused",
    });
    expect(result.code).not.toBe(0);
    expect(result.out).toContain("Settings → Secrets");
  });

  test("a box Livepatch cannot run on warns and carries on", async () => {
    const { result } = await runPro({
      keys: "UBUNTU_PRO_TOKEN",
      attached: true,
      services: ["esm-apps"],
      enableFails: true,
    });
    expect(result.code).toBe(0);
    expect(result.out).toContain("WARNING: Livepatch would not turn on");
  });

  test("an answer it cannot read stops the converge", async () => {
    const { result, calls } = await runPro({
      keys: "UBUNTU_PRO_TOKEN",
      isAttachedAnswer: `{"errors": [{"title": "x"}], "result": "failure"}`,
    });
    expect(result.code).not.toBe(0);
    expect(calls).not.toContain("attach --");
  });
});
