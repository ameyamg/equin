import { z } from "zod";
import { BOX_OS_PROBLEM_KINDS, type BoxOsProblemKind } from "./verdict";
import { BOX_OS_SCOPES } from "./facts";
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
  /** What equin installed on the box; reports filed before it was recorded were all of servers hosting a site. */
  scope: z.enum(BOX_OS_SCOPES).default("hosts-site"),
});
export type BoxOsReportPayload = z.infer<typeof BoxOsReportPayloadSchema>;

/** Deduped on the server and WHAT is behind: a standing problem is one report with a rising count. */
export const boxOsReportFingerprint = (d: BoxOsReportPayload): string =>
  `${BOX_OS_REPORT_KIND}:${d.serverId}:${d.problem}`;

export const boxOsReportSummary = (d: BoxOsReportPayload): string =>
  `${BOX_OS_REPORT_TAG} ${d.serverName}: ${d.text}`;

/**
 * How an agent reads the report's box, read-only: a server that hosts no site
 * is addressed by itself (`--server`), a site's by its site.
 */
export function boxOsReadCommand(d: BoxOsReportPayload): string {
  return d.scope === "no-site"
    ? `./equin box run --server ${d.serverId}`
    : "./equin box run";
}

/** What to do about a report's problem — its task text — on a box of its scope. */
export function boxOsRemedy(d: BoxOsReportPayload): string {
  const run = boxOsReadCommand(d);
  if (d.scope === "no-site") {
    const owners = NO_SITE_REMEDY[d.problem];
    if (owners !== undefined) return owners(run);
  }
  return siteRemedy(run)[d.problem];
}

/**
 * A server that hosts no site: no deploy keeps converge's apt policy or its
 * reboot window on it, so what keeps it up to date is its owner's setup.
 */
const NO_SITE_REMEDY: Partial<
  Record<BoxOsProblemKind, (run: string) => string>
> = {
  "reboot-pending": (run) =>
    `Installed kernel or libc updates are not running until the machine reboots. It hosts no site, so no deploy keeps equin's weekly reboot window on it (a window left from a site it once hosted is no longer maintained): its owner reboots it when convenient. \`/var/run/reboot-required.pkgs\` (read through \`${run}\`) names what asked.`,
  "security-updates": (run) =>
    `Security updates are waiting. This server hosts no site, so no deploy installed equin's update policy on it: whether they install by themselves is its owner's apt setup (\`systemctl status apt-daily-upgrade.timer\`, \`/etc/apt/apt.conf.d/\`, read through \`${run}\`). Install them in a tier-3 window, or set up unattended-upgrades with its owner.`,
  "lists-stale": (run) =>
    `apt's package lists are not being refreshed, so nothing new is seen. This server hosts no site, so no deploy turned on apt's daily timers: check \`systemctl status apt-daily.timer\` (through \`${run}\`) and its owner's apt setup.`,
};

const siteRemedy = (run: string): Record<BoxOsProblemKind, string> => ({
  "reboot-pending": `Installed kernel or libc updates are not running until the box reboots. The box reboots itself in its weekly reboot window (\`${REBOOT_WINDOW_UNIT}.timer\`, ${rebootWindowCalendar()}, installed by every deploy) when an update asks. To apply them now, as root on the box: \`systemctl start --no-block ${REBOOT_WINDOW_UNIT}.service\` (it waits for apt and any deploy in flight, and reboots only if a reboot is still asked for; about 30 s of 5xx while the box is down). If the row says the window fired and the box did not reboot: \`journalctl -u ${REBOOT_WINDOW_UNIT}.service\` (through \`${run}\`). If it says there is no window: deploy the site once.`,
  "security-updates": `unattended-upgrades should install security updates daily. Read \`/var/log/unattended-upgrades/unattended-upgrades.log\` (\`${run}\`) for why these were skipped (held, phased, a dpkg error), then fix the cause.`,
  "lists-stale":
    "apt-daily has stopped refreshing the package lists, so nothing new is seen or installed. Check `systemctl status apt-daily.timer apt-daily-upgrade.timer` and `/etc/apt/apt.conf.d/20auto-upgrades` on the box.",
  "caddy-behind":
    "Caddy (all public TLS) comes from its own apt repository, which unattended-upgrades does not take by default. Upgrade it (`apt-get install caddy` in a tier-3 window) and make converge's update policy include its origin.",
  "support-ending":
    "The release stops getting standard security updates. Plan the move to the next LTS release (a fresh box, or `do-release-upgrade`), before the date.",
  "updates-unreadable": `\`apt list --upgradable\` did not answer as expected on the box: read the probe's detail and run it by hand with \`${run}\`.`,
});
