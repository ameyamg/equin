import { z } from "zod";
import { BOX_OS_PROBLEM_KINDS } from "./verdict";
import { REBOOT_WINDOW_UNIT, rebootWindowCalendar } from "./reboot-window";

export const BOX_OS_REPORT_KIND = "box-os-behind";
export const BOX_OS_REPORT_TAG = "[box-os]";

/** A server's OS has stood behind past its grace: one report per server and problem. */
export const BoxOsReportPayloadSchema = z.object({
  serverId: z.string(),
  serverName: z.string(),
  problem: z.enum(BOX_OS_PROBLEM_KINDS),
  level: z.enum(["attention", "critical"]),
  text: z.string(),
  os: z.string(),
  kernel: z.string(),
});
export type BoxOsReportPayload = z.infer<typeof BoxOsReportPayloadSchema>;

/** Deduped on the server and WHAT is behind: a standing problem is one report with a rising count. */
export const boxOsReportFingerprint = (d: BoxOsReportPayload): string =>
  `${BOX_OS_REPORT_KIND}:${d.serverId}:${d.problem}`;

export const boxOsReportSummary = (d: BoxOsReportPayload): string =>
  `${BOX_OS_REPORT_TAG} ${d.serverName}: ${d.text}`;

/** What to do about each problem — the report's task text. */
export const BOX_OS_REMEDY: Record<
  (typeof BOX_OS_PROBLEM_KINDS)[number],
  string
> = {
  "reboot-pending": `Installed kernel or libc updates are not running until the box reboots. The box reboots itself in its weekly reboot window (\`${REBOOT_WINDOW_UNIT}.timer\`, ${rebootWindowCalendar()}, installed by every deploy) when an update asks. To apply them now, as root on the box: \`systemctl start --no-block ${REBOOT_WINDOW_UNIT}.service\` (it waits for apt and any deploy in flight, and reboots only if a reboot is still asked for; about 30 s of 5xx while the box is down). If the row says the window fired and the box did not reboot: \`journalctl -u ${REBOOT_WINDOW_UNIT}.service\` (through \`./equin box run\`). If it says there is no window: deploy the site once.`,
  "security-updates":
    "unattended-upgrades should install security updates daily. Read `/var/log/unattended-upgrades/unattended-upgrades.log` (`./equin box run`) for why these were skipped (held, phased, a dpkg error), then fix the cause.",
  "lists-stale":
    "apt-daily has stopped refreshing the package lists, so nothing new is seen or installed. Check `systemctl status apt-daily.timer apt-daily-upgrade.timer` and `/etc/apt/apt.conf.d/20auto-upgrades` on the box.",
  "caddy-behind":
    "Caddy (all public TLS) comes from its own apt repository, which unattended-upgrades does not take by default. Upgrade it (`apt-get install caddy` in a tier-3 window) and make converge's update policy include its origin.",
  "support-ending":
    "The release stops getting standard security updates. Plan the move to the next LTS release (a fresh box, or `do-release-upgrade`), before the date.",
  "updates-unreadable":
    "`apt list --upgradable` did not answer as expected on the box: read the probe's detail and run it by hand with `./equin box run`.",
};
