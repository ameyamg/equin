import type { BoxOsFacts } from "./facts";
import { APT_SESSION_GAP_MS, BOX_OS_PACKAGE_NAMES_MAX } from "./facts";
import { REBOOT_WINDOW_UNIT } from "./reboot-window";

const MARK = "@@box-os ";
/** The line `apt list`'s exit status is printed on, last in its section. */
const RC = "@@rc ";

/**
 * The one read-only command the probe runs on the box, as `equin-inspect`
 * (bash, through the inspect shell). Every section opens with a
 * `@@box-os <name>` line, so a section the box cannot answer is an empty
 * section, never a shifted one. Nothing here writes: `apt list` and
 * `apt-cache policy` read apt's cached lists, refreshed by the box's own
 * apt-daily timer.
 */
export const BOX_OS_PROBE_COMMAND = [
  `s() { printf '\\n${MARK}%s\\n' "$1"; }`,
  "s now; date +%s",
  "s os-release; cat /etc/os-release",
  "s kernel; uname -r",
  "s booted; awk '/^btime/{print $2}' /proc/stat",
  "s reboot; if [ -e /var/run/reboot-required ]; then stat -c '%W %Y' /var/run/reboot-required; fi",
  "s reboot-pkgs; cat /var/run/reboot-required.pkgs 2>/dev/null",
  // The window: its timer's load and active state and next firing, and when
  // its reboot service last started — which it does only when a reboot was
  // asked for (ConditionPathExists), and which a timer restart does not
  // clear. Dates as epoch seconds; one `date` cannot read is passed on as
  // written, so the parse fails loudly instead of reading "never".
  `s reboot-window; t=${REBOOT_WINDOW_UNIT}.timer; systemctl show "$t" -p LoadState -p ActiveState; ep() { v="$(systemctl show "$1" -p "$2" --value)"; x=""; if [ -n "$v" ]; then x="$(date -d "$v" +%s 2>/dev/null)" || x="unparsed:$v"; fi; printf '%s=%s\\n' "$2" "$x"; }; ep "$t" NextElapseUSecRealtime; ep ${REBOOT_WINDOW_UNIT}.service ExecMainStartTimestamp`,
  `s distro-info; (. /etc/os-release && cat "/usr/share/distro-info/$ID.csv" 2>/dev/null)`,
  // update-success-stamp is written by Ubuntu's apt hook (update-notifier-common);
  // without it, lists/partial is touched by every `apt update` that ran.
  "s lists-updated; stat -c %Y /var/lib/apt/periodic/update-success-stamp 2>/dev/null || stat -c %Y /var/lib/apt/lists/partial 2>/dev/null",
  `s upgradable; LC_ALL=C apt list --upgradable 2>/dev/null; echo "${RC}$?"`,
  // apt's own record of what it installed: the box's UTC offset first (the
  // log writes local time), then the recent entries' dates and package lines.
  "s apt-history; date +%z; tail -n 400 /var/log/apt/history.log 2>/dev/null | grep -E '^(Start-Date|End-Date|Install|Upgrade): ' | cut -c1-8000",
  "s caddy; LC_ALL=C apt-cache policy caddy 2>/dev/null | head -3",
  "s end",
].join("\n");

/** The probe's answer did not have the shape {@link BOX_OS_PROBE_COMMAND} writes. */
export class BoxOsProbeParseError extends Error {
  override name = "BoxOsProbeParseError";
}

function sections(stdout: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  let current: string[] | null = null;
  for (const line of stdout.split("\n")) {
    if (line.startsWith(MARK)) {
      current = [];
      out.set(line.slice(MARK.length).trim(), current);
    } else if (current !== null && line !== "") {
      current.push(line);
    }
  }
  if (!out.has("end")) {
    throw new BoxOsProbeParseError(
      "The probe's answer ends early (no end section): the command did not finish.",
    );
  }
  return out;
}

function epochSeconds(text: string | undefined, what: string): number {
  if (text === undefined || !/^\d+$/.test(text.trim()))
    throw new BoxOsProbeParseError(
      `${what}: expected epoch seconds, got ${JSON.stringify(text)}`,
    );
  return Number(text.trim()) * 1000;
}

function osRelease(lines: readonly string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of lines) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line);
    if (!m) continue;
    out.set(m[1]!, m[2]!.replace(/^"(.*)"$|^'(.*)'$/, "$1$2"));
  }
  return out;
}

function uniqueInOrder(items: readonly string[]): string[] {
  return [...new Set(items)];
}

/**
 * The release's end of standard support from the box's `distro-info-data`
 * table (`version,codename,series,created,release,eol[,eol-server,…]`),
 * matched by the codename (`series` column).
 */
function supportOf(
  lines: readonly string[],
  codename: string | null,
): BoxOsFacts["support"] {
  if (lines.length === 0) return { kind: "unknown", reason: "no-table" };
  const header = lines[0]!.split(",");
  const series = header.indexOf("series");
  const version = header.indexOf("version");
  const eol = header.indexOf("eol");
  const eolServer = header.indexOf("eol-server");
  if (series < 0 || eol < 0) return { kind: "unknown", reason: "no-table" };
  const row = lines
    .slice(1)
    .map((l) => l.split(","))
    .find((cols) => codename !== null && cols[series] === codename);
  if (row === undefined)
    return { kind: "unknown", reason: "release-not-listed" };
  const date = [eolServer >= 0 ? row[eolServer] : undefined, row[eol]].find(
    (d) => d !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(d),
  );
  if (date === undefined) return { kind: "unknown", reason: "no-date" };
  return {
    kind: "known",
    endsOn: date,
    release: version >= 0 ? (row[version] ?? codename!) : codename!,
  };
}

/** `apt list --upgradable` lines: `name/suite[,suite] version arch [upgradable from: x]`. */
function updatesOf(section: readonly string[]): BoxOsFacts["updates"] {
  const rcLine = section.at(-1);
  if (rcLine === undefined || !rcLine.startsWith(RC)) {
    return {
      kind: "unreadable",
      detail: "apt list's exit status is missing: the listing was cut short",
    };
  }
  const rc = rcLine.slice(RC.length).trim();
  if (rc !== "0") {
    return { kind: "unreadable", detail: `apt list exited ${rc}` };
  }
  const lines = section.slice(0, -1);
  if (lines[0] === undefined || !lines[0].startsWith("Listing")) {
    return {
      kind: "unreadable",
      detail:
        lines.length === 0
          ? "apt list printed nothing (is apt installed?)"
          : `apt list answered ${JSON.stringify(lines[0]!.slice(0, 200))}`,
    };
  }
  const security: string[] = [];
  let otherCount = 0;
  for (const line of lines.slice(1)) {
    const m = /^([^/\s]+)\/(\S+)\s/.exec(line);
    if (!m) continue;
    const suites = m[2]!.split(",");
    if (suites.some((s) => s.endsWith("-security"))) security.push(m[1]!);
    else otherCount++;
  }
  return {
    kind: "read",
    security: security.slice(0, BOX_OS_PACKAGE_NAMES_MAX),
    securityCount: security.length,
    otherCount,
  };
}

function caddyOf(lines: readonly string[]): BoxOsFacts["caddy"] {
  const field = (name: string) =>
    lines
      .map((l) => new RegExp(`^\\s*${name}:\\s*(\\S+)`).exec(l))
      .find((m) => m !== null)?.[1];
  const installed = field("Installed");
  const candidate = field("Candidate");
  if (installed === undefined || installed === "(none)")
    return { kind: "not-installed" };
  return {
    kind: "installed",
    installed,
    candidate:
      candidate === undefined || candidate === "(none)" ? installed : candidate,
  };
}

/** The window timer's `systemctl show` lines; an answer missing from a probe that ran it is an error. */
function rebootWindowOf(
  lines: readonly string[] | undefined,
): BoxOsFacts["rebootWindow"] {
  // An answer recorded before the probe read the window.
  if (lines === undefined) return { kind: "not-read" };
  const props = new Map(
    lines.map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i), l.slice(i + 1).trim()] as const;
    }),
  );
  const load = props.get("LoadState");
  if (load === undefined)
    throw new BoxOsProbeParseError(
      `The reboot window's timer answered no LoadState: ${JSON.stringify(lines.join("; ").slice(0, 200))}`,
    );
  if (load === "not-found") return { kind: "absent" };
  const at = (name: string) => {
    const v = props.get(name);
    return v === undefined || v === "" ? null : epochSeconds(v, name);
  };
  const scheduled = props.get("ActiveState") === "active";
  return {
    kind: "installed",
    scheduled,
    nextAt: scheduled ? at("NextElapseUSecRealtime") : null,
    lastRanAt: at("ExecMainStartTimestamp"),
  };
}

/** `2026-12-04  06:40:41` in the box's offset (`+0000`) → epoch ms; null when unreadable. */
function aptDate(text: string, offset: string): number | null {
  const m = /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})$/.exec(text.trim());
  const o = /^([+-])(\d{2})(\d{2})$/.exec(offset.trim());
  if (!m || !o) return null;
  const ms = Date.parse(`${m[1]}T${m[2]}${o[1]}${o[2]}:${o[3]}`);
  return Number.isNaN(ms) ? null : ms;
}

/**
 * The newest install session in apt's history section: entries (a
 * `Start-Date` and the lines up to the next) that installed or upgraded
 * something, grouped while less than {@link APT_SESSION_GAP_MS} apart. An
 * entry whose dates cannot be read is skipped; a missing section (an older
 * stored answer) is `not-read`.
 */
function lastInstallOf(
  lines: readonly string[] | undefined,
): BoxOsFacts["lastInstall"] {
  if (lines === undefined) return { kind: "not-read" };
  const [offset = "", ...rest] = lines;
  interface Entry {
    start: number;
    end: number;
    packages: string[];
  }
  const entries: Entry[] = [];
  let current: Entry | null = null;
  for (const line of rest) {
    const colon = line.indexOf(": ");
    const key = line.slice(0, colon);
    const value = line.slice(colon + 2);
    if (key === "Start-Date") {
      const start = aptDate(value, offset);
      current = start === null ? null : { start, end: start, packages: [] };
      if (current !== null) entries.push(current);
    } else if (current === null) {
      continue;
    } else if (key === "End-Date") {
      current.end = aptDate(value, offset) ?? current.end;
    } else {
      // `name:arch (old, new), name2:arch (new, automatic)`.
      for (const m of value.matchAll(/(?:^|\), )([^\s:(),]+)(?::[^\s(]+)? \(/g))
        current.packages.push(m[1]!);
    }
  }
  const installs = entries.filter((e) => e.packages.length > 0);
  const last = installs.at(-1);
  if (last === undefined) return { kind: "none" };
  let first = installs.length - 1;
  while (
    first > 0 &&
    installs[first]!.start - installs[first - 1]!.end < APT_SESSION_GAP_MS
  )
    first--;
  const packages = uniqueInOrder(
    installs.slice(first).flatMap((e) => e.packages),
  );
  return {
    kind: "read",
    at: last.end,
    packages: packages.slice(0, BOX_OS_PACKAGE_NAMES_MAX),
    packageCount: packages.length,
  };
}

/** Read the probe's stdout into facts; throws {@link BoxOsProbeParseError} on an answer of another shape. */
export function parseBoxOsProbe(stdout: string): BoxOsFacts {
  const s = sections(stdout);
  const get = (name: string) => s.get(name) ?? [];
  const release = osRelease(get("os-release"));
  const id = release.get("ID");
  if (id === undefined)
    throw new BoxOsProbeParseError("/etc/os-release names no ID.");
  const codename =
    release.get("VERSION_CODENAME") ?? release.get("UBUNTU_CODENAME") ?? null;
  const kernel = get("kernel")[0];
  if (kernel === undefined)
    throw new BoxOsProbeParseError("uname -r printed nothing.");

  const rebootStat = get("reboot")[0];
  let reboot: BoxOsFacts["reboot"] = null;
  if (rebootStat !== undefined) {
    const [birth, mtime] = rebootStat.trim().split(/\s+/);
    const packages = uniqueInOrder(get("reboot-pkgs").map((l) => l.trim()));
    reboot = {
      // stat prints 0 (or `-`) when the filesystem keeps no birth time.
      since:
        birth !== undefined && /^\d+$/.test(birth) && birth !== "0"
          ? Number(birth) * 1000
          : null,
      lastAskedAt: epochSeconds(mtime, "reboot-required's mtime"),
      packages: packages.slice(0, BOX_OS_PACKAGE_NAMES_MAX),
      packageCount: packages.length,
    };
  }

  const listsUpdated = get("lists-updated")[0];
  return {
    readAt: epochSeconds(get("now")[0], "date +%s"),
    os: {
      id,
      versionId: release.get("VERSION_ID") ?? "",
      prettyName: release.get("PRETTY_NAME") ?? id,
      codename,
    },
    kernel: kernel.trim(),
    bootedAt: epochSeconds(get("booted")[0], "/proc/stat btime"),
    reboot,
    rebootWindow: rebootWindowOf(s.get("reboot-window")),
    support: supportOf(get("distro-info"), codename),
    listsUpdatedAt:
      listsUpdated === undefined
        ? null
        : epochSeconds(listsUpdated, "update-success-stamp's mtime"),
    updates: updatesOf(get("upgradable")),
    caddy: caddyOf(get("caddy")),
    lastInstall: lastInstallOf(s.get("apt-history")),
  };
}
