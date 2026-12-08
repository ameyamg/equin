import { REBOOT_WINDOW_UNIT } from "./reboot-window";

/**
 * On-demand maintenance of a deployed box: what its timers do, now — the
 * box's OWN units, in the order the timers run them, never a hand-written
 * apt or reboot path, so a run is also the test that the automatic path
 * works.
 *
 * 1. `apt-daily.service` — refresh the package lists (and download).
 * 2. `apt-daily-upgrade.service` — unattended-upgrades, under converge's
 *    update policy.
 * 3. `equin-reboot-window.service` — reboots only if an update left
 *    `/var/run/reboot-required`, waiting for apt and the box's deploy lock.
 *
 * `./equin deploy maintain` runs {@link boxMaintenanceSh} as root under the
 * deploy lock (so no deploy runs beside the upgrade), then follows the reboot
 * from outside and holds the site's health gate once the box is back.
 */

/**
 * apt's periodic stamps. `apt.systemd.daily` runs each job at most once per
 * `APT::Periodic` interval (a day), judged against these files' dates, and
 * records a job only when it succeeded — so a start the same day as the
 * timer's would skip everything, and a stamp present afterwards says the job
 * ran and succeeded (its own exit status is always 0).
 */
const PERIODIC_DIR = "/var/lib/apt/periodic";
const UPDATE_STAMP_PATH = `${PERIODIC_DIR}/update-stamp`;
const DOWNLOAD_STAMP_PATH = `${PERIODIC_DIR}/download-upgradeable-stamp`;
const UPGRADE_STAMP_PATH = `${PERIODIC_DIR}/upgrade-stamp`;

/**
 * The exit status by which the maintenance script says apt itself failed (a
 * mirror down, a dpkg error, a held package): the box's or the network's
 * problem, which the CLI reports as a refusal, its last stderr line the
 * sentence — never as a fault of equin's script. Distinct from every status
 * the strict preamble's `set -e` can end with (a command's own).
 */
export const BOX_MAINTENANCE_REFUSED_EXIT = 75;

/**
 * The line the maintenance script writes to its original stdout (fd 3) as
 * its last act — everything else goes to stderr, the transcript.
 *
 * - `no-reboot` — no update asked for one.
 * - `reboot <boot_id> <condition-ts>` — the window's service was started
 *   (`--no-block`: it waits for the deploy lock this script holds); the boot
 *   it is leaving, and the service's `ConditionTimestampMonotonic` before the
 *   start, so a skipped start (the reboot no longer asked for) can be told
 *   from one not yet run.
 */
export type BoxMaintenanceOutcome =
  | { kind: "no-reboot" }
  | { kind: "reboot"; bootId: string; conditionBefore: number };

export class BoxMaintenanceParseError extends Error {
  override name = "BoxMaintenanceParseError";
}

/** Read the maintenance script's stdout; throws on another shape. */
export function parseBoxMaintenanceOutcome(
  stdout: string,
): BoxMaintenanceOutcome {
  const line = stdout.trim().split("\n").at(-1)?.trim() ?? "";
  if (line === "no-reboot") return { kind: "no-reboot" };
  const m = /^reboot ([0-9a-f-]{36}) (\d+)$/.exec(line);
  if (m) {
    return { kind: "reboot", bootId: m[1]!, conditionBefore: Number(m[2]) };
  }
  throw new BoxMaintenanceParseError(
    `The maintenance script ended without its outcome line: ${JSON.stringify(stdout.slice(-300))}`,
  );
}

/**
 * The body of the maintenance script (the CLI adds the shebang and the strict
 * preamble). Runs as root under the deploy lock. Fails — before any reboot —
 * when either apt job did not succeed, printing the box's own log of it.
 */
export function boxMaintenanceSh(
  /** Prefixed to every file path the script reads or removes: a test's sandbox. */
  root = "",
): string {
  const unit = `${REBOOT_WINDOW_UNIT}.service`;
  const UPDATE_STAMP = `${root}${UPDATE_STAMP_PATH}`;
  const DOWNLOAD_STAMP = `${root}${DOWNLOAD_STAMP_PATH}`;
  const UPGRADE_STAMP = `${root}${UPGRADE_STAMP_PATH}`;
  return `# Progress to stderr (the transcript); fd 3 carries the one outcome line.
exec 3>&1 1>&2

BOX_REFUSED=${BOX_MAINTENANCE_REFUSED_EXIT}
HISTORY=${root}/var/log/apt/history.log
UU_LOG=${root}/var/log/unattended-upgrades/unattended-upgrades.log
REBOOT_REQUIRED=${root}/var/run/reboot-required
size_of() { if [ -e "$1" ]; then wc -c < "$1" | tr -d ' '; else echo 0; fi; }
# What a log gained since offset $2 (all of it when it rotated meanwhile).
grown() { if [ "$(size_of "$1")" -lt "$2" ]; then cat "$1" 2>/dev/null || true; else tail -c +"$(( $2 + 1 ))" "$1" 2>/dev/null || true; fi; }
H0="$(size_of "$HISTORY")"
U0="$(size_of "$UU_LOG")"
echo "[~] kernel $(uname -r), up since $(uptime -s)"

# Start a unit and wait for the unit itself to end, never trusting
# \`systemctl start\`'s return: an upgrade of systemd or dbus cuts its D-Bus
# connection, so it returns early ("Connection reset by peer") while the unit
# is still activating (equin.ai, 2026-12-08). Read again every 5 s until it is
# no longer (de)activating — nothing signals a waiter across a dbus restart,
# and the SSH session's own deadline bounds the wait. An empty answer is
# systemd unreachable mid-restart: keep reading. Leaves the unit's Result in
# UNIT_RESULT.
run_unit() {
  if ! systemctl start "$1"; then
    echo "[~] systemctl start $1 returned without the unit's end; waiting for the unit itself"
  fi
  local state
  while :; do
    state="$(systemctl show "$1" -p ActiveState --value 2>/dev/null || true)"
    case "$state" in
      activating|deactivating|reloading|"") sleep 5 ;;
      *) break ;;
    esac
  done
  UNIT_RESULT="$(systemctl show "$1" -p Result --value 2>/dev/null || true)"
  echo "[~] $1 ended: $state (Result=$UNIT_RESULT)"
}

# ── 1. Make today's run due ──────────────────────────────────────────────────
# Without its stamps apt.systemd.daily treats each job as due, exactly as the
# timer's next run would; with them, a second run the same day does nothing.
rm -f ${UPDATE_STAMP} ${DOWNLOAD_STAMP} ${UPGRADE_STAMP}

# ── 2. Refresh the package lists (apt-daily.service) ─────────────────────────
echo "[~] refreshing package lists: systemctl start apt-daily.service"
run_unit apt-daily.service
if [ "$UNIT_RESULT" != success ] || [ ! -e ${UPDATE_STAMP} ]; then
  journalctl -u apt-daily.service -n 40 --no-pager >&2 || true
  echo "maintain: apt-daily.service ran but apt-get update did not succeed (Result=$UNIT_RESULT, ${UPDATE_STAMP} \$( [ -e ${UPDATE_STAMP} ] && echo present || echo missing ); its journal above) — nothing was installed or rebooted" >&2
  exit "$BOX_REFUSED"
fi
echo "[ok] package lists refreshed"

# ── 3. Install updates (apt-daily-upgrade.service) ───────────────────────────
echo "[~] installing updates: systemctl start apt-daily-upgrade.service"
run_unit apt-daily-upgrade.service
if [ "$UNIT_RESULT" != success ] || [ ! -e ${UPGRADE_STAMP} ]; then
  grown "$UU_LOG" "$U0" | tail -n 40 >&2
  journalctl -u apt-daily-upgrade.service -n 20 --no-pager >&2 || true
  echo "maintain: apt-daily-upgrade.service ran but unattended-upgrades did not succeed (Result=$UNIT_RESULT, ${UPGRADE_STAMP} \$( [ -e ${UPGRADE_STAMP} ] && echo present || echo missing ); its log above) — the box was not rebooted" >&2
  exit "$BOX_REFUSED"
fi
installed="$(grown "$HISTORY" "$H0" | grep -E '^(Install|Upgrade|Remove): ' || true)"
if [ -z "$installed" ]; then
  echo "[ok] nothing to install"
else
  echo "[ok] installed:"
  printf '%s\\n' "$installed" | cut -c1-2000 | sed 's/^/    /'
fi

# ── 4. The reboot window ─────────────────────────────────────────────────────
if [ -e "$REBOOT_REQUIRED" ]; then
  echo "[~] a reboot is asked for by: $( { tr '\\n' ' ' < "$REBOOT_REQUIRED.pkgs"; } 2>/dev/null || true)"
  before="$(systemctl show ${unit} -p ConditionTimestampMonotonic --value)"
  boot="$(cat ${root}/proc/sys/kernel/random/boot_id)"
  # --no-block: the service waits for the deploy lock this script holds, and
  # reboots once the script has ended.
  systemctl start --no-block ${unit}
  echo "[~] started ${unit}: the box reboots once this script releases the deploy lock"
  printf 'reboot %s %s\\n' "$boot" "\${before:-0}" >&3
else
  echo "[ok] no reboot needed"
  echo no-reboot >&3
fi
`;
}

/**
 * The command the CLI runs (as root, over SSH) while it follows the reboot:
 * the boot id, then the window service's state. Read by
 * {@link judgeRebootProgress}.
 */
export const REBOOT_PROGRESS_COMMAND = `cat /proc/sys/kernel/random/boot_id; systemctl show ${REBOOT_WINDOW_UNIT}.service -p ActiveState -p ConditionResult -p ConditionTimestampMonotonic -p Result`;

/** Where a started reboot stands, as one read of {@link REBOOT_PROGRESS_COMMAND} says. */
export type RebootProgress =
  /** A new boot: the box rebooted. */
  | { kind: "rebooted" }
  /** The service ran its condition after the start and skipped: no reboot asked for any more. */
  | { kind: "skipped" }
  /** The service failed (it could not reboot). */
  | { kind: "failed"; detail: string }
  /** Still on the same boot: the service waits (for apt, the lock) or the shutdown is underway. */
  | { kind: "waiting"; state: string };

export function judgeRebootProgress(
  stdout: string,
  before: { bootId: string; conditionBefore: number },
): RebootProgress {
  const [bootLine = "", ...rest] = stdout.trim().split("\n");
  const bootId = bootLine.trim();
  if (!/^[0-9a-f-]{36}$/.test(bootId)) {
    throw new BoxMaintenanceParseError(
      `The box answered no boot id: ${JSON.stringify(stdout.slice(0, 300))}`,
    );
  }
  if (bootId !== before.bootId) return { kind: "rebooted" };
  const props = new Map(
    rest.map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()] as const;
    }),
  );
  const active = props.get("ActiveState") ?? "";
  const conditionAt = Number(props.get("ConditionTimestampMonotonic") ?? "0");
  // Killed by a signal: the shutdown stopping the service (its
  // `sleep infinity` holds the lock until then) — the box is going down.
  if (active === "failed" && props.get("Result") === "signal") {
    return { kind: "waiting", state: "stopping for the reboot" };
  }
  if (active === "failed") {
    return {
      kind: "failed",
      detail: `${REBOOT_WINDOW_UNIT}.service failed (Result=${props.get("Result") ?? "?"})`,
    };
  }
  if (
    active === "inactive" &&
    conditionAt > before.conditionBefore &&
    props.get("ConditionResult") === "no"
  ) {
    return { kind: "skipped" };
  }
  return { kind: "waiting", state: active || "unknown" };
}
