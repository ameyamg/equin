import type { BoxOsFacts } from "./facts";
import { BOX_REBOOT_WINDOW_PERIOD_MS } from "./reboot-window";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * How long each condition may stand before it needs a look. Each grace is
 * longer than the box's own cycle that should clear it: unattended-upgrades
 * and the apt lists run daily, so a security update or a stale list older
 * than two days means the cycle stopped; a reboot is taken at the weekly
 * window (`BOX_REBOOT_WINDOW`), so one pending past a window and a day means
 * the window did not reboot; Caddy's repository is not a security origin, so a
 * week.
 */
export const BOX_OS_THRESHOLDS = Object.freeze({
  rebootAttentionMs: BOX_REBOOT_WINDOW_PERIOD_MS + DAY_MS,
  rebootCriticalMs: 30 * DAY_MS,
  securityAttentionMs: 2 * DAY_MS,
  listsStaleMs: 2 * DAY_MS,
  caddyAttentionMs: 7 * DAY_MS,
  /** Standard support ending within this window needs a plan (attention, shown — not reported). */
  supportEndingMs: 180 * DAY_MS,
  /** …and within this one it is urgent (critical, reported). */
  supportUrgentMs: 30 * DAY_MS,
  /** A probe older than this is dated in the row's summary (the job runs every six hours). */
  readStaleMs: 26 * HOUR_MS,
});

/**
 * When what the box itself does not date was first seen (local ms), kept
 * across probes: each waiting security update by package (so a stream of
 * new updates, each installed within a day, never reads as one update
 * waiting for days), and Caddy being behind.
 */
export interface BoxOsSince {
  securitySeen: Readonly<Record<string, number>>;
  caddySince: number | null;
}

/** When the oldest security update still waiting was first seen, or null when none is. */
export function oldestSecuritySeen(
  facts: BoxOsFacts,
  since: BoxOsSince,
): number | null {
  if (facts.updates.kind !== "read") return null;
  const seen = facts.updates.security
    .map((p) => since.securitySeen[p])
    .filter((t) => t !== undefined);
  return seen.length > 0 ? Math.min(...seen) : null;
}

export const BOX_OS_PROBLEM_KINDS = [
  "reboot-pending",
  "security-updates",
  "lists-stale",
  "caddy-behind",
  "support-ending",
  "updates-unreadable",
] as const;
export type BoxOsProblemKind = (typeof BOX_OS_PROBLEM_KINDS)[number];

export type BoxOsLevel = "info" | "attention" | "critical";

/** One thing the box is behind on, with how much it matters now. */
export interface BoxOsProblem {
  kind: BoxOsProblemKind;
  level: BoxOsLevel;
  /** One clause, sentence case ("Reboot pending for 122 days"). */
  text: string;
}

const LEVEL_RANK: Record<BoxOsLevel, number> = {
  info: 0,
  attention: 1,
  critical: 2,
};

/** "1 day" / "122 days" / "5 hours" — whole units, no locale. */
export function spanWords(ms: number): string {
  if (ms < DAY_MS) {
    const h = Math.max(1, Math.floor(ms / HOUR_MS));
    return `${h} hour${h === 1 ? "" : "s"}`;
  }
  const d = Math.floor(ms / DAY_MS);
  return `${d} day${d === 1 ? "" : "s"}`;
}

const count = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** What asked for the reboot, in a few words: kernels counted, the rest named. */
function rebootCause(reboot: NonNullable<BoxOsFacts["reboot"]>): string {
  const kernels = reboot.packages.filter((p) => p.startsWith("linux-image-"));
  const rest = reboot.packages.filter(
    (p) => !p.startsWith("linux-image-") && p !== "linux-base",
  );
  const parts = [
    kernels.length > 0 ? count(kernels.length, "kernel update") : null,
    ...rest.slice(0, 3),
  ].filter((p) => p !== null);
  return parts.length > 0 ? ` (${parts.join(", ")})` : "";
}

/**
 * Every condition the box is behind on, worst first. Pure: `now` is this
 * computer's clock, `since` the first-seen times the store kept.
 */
export function boxOsProblems(
  facts: BoxOsFacts,
  since: BoxOsSince,
  now: number,
): BoxOsProblem[] {
  const t = BOX_OS_THRESHOLDS;
  const problems: BoxOsProblem[] = [];
  // The box's clock dates what the box dates; the span is measured on it too.
  const boxNow = facts.readAt;

  if (facts.reboot !== null) {
    const from = facts.reboot.since ?? facts.reboot.lastAskedAt;
    const age = Math.max(0, boxNow - from);
    problems.push({
      kind: "reboot-pending",
      level:
        age >= t.rebootCriticalMs
          ? "critical"
          : age >= t.rebootAttentionMs
            ? "attention"
            : "info",
      text: `Reboot pending ${facts.reboot.since === null ? "at least " : ""}for ${spanWords(age)}${rebootCause(facts.reboot)}`,
    });
  }

  if (facts.updates.kind === "unreadable") {
    problems.push({
      kind: "updates-unreadable",
      level: "attention",
      text: `Waiting updates could not be read: ${facts.updates.detail}`,
    });
  } else if (facts.updates.securityCount > 0) {
    const oldest = oldestSecuritySeen(facts, since);
    const age = oldest === null ? 0 : Math.max(0, now - oldest);
    problems.push({
      kind: "security-updates",
      level: age >= t.securityAttentionMs ? "attention" : "info",
      text: `${count(facts.updates.securityCount, "security update")} waiting${age >= HOUR_MS ? ` for ${spanWords(age)}` : ""}`,
    });
  }

  if (facts.listsUpdatedAt === null) {
    problems.push({
      kind: "lists-stale",
      level: "attention",
      text: "apt has no record of refreshing its package lists",
    });
  } else if (boxNow - facts.listsUpdatedAt >= t.listsStaleMs) {
    problems.push({
      kind: "lists-stale",
      level: "attention",
      text: `apt last refreshed its package lists ${spanWords(boxNow - facts.listsUpdatedAt)} ago`,
    });
  }

  if (
    facts.caddy.kind === "installed" &&
    facts.caddy.installed !== facts.caddy.candidate
  ) {
    const age =
      since.caddySince === null ? 0 : Math.max(0, now - since.caddySince);
    problems.push({
      kind: "caddy-behind",
      level: age >= t.caddyAttentionMs ? "attention" : "info",
      text: `Caddy ${facts.caddy.installed}, ${facts.caddy.candidate} available`,
    });
  }

  if (facts.support.kind === "known") {
    const ends = Date.parse(`${facts.support.endsOn}T00:00:00Z`);
    const left = ends - boxNow;
    if (left <= 0) {
      problems.push({
        kind: "support-ending",
        level: "critical",
        text: `${facts.os.prettyName} left standard support on ${facts.support.endsOn}`,
      });
    } else if (left <= t.supportEndingMs) {
      problems.push({
        kind: "support-ending",
        level: left <= t.supportUrgentMs ? "critical" : "attention",
        text: `${facts.os.prettyName} leaves standard support in ${spanWords(left)} (${facts.support.endsOn})`,
      });
    }
  }

  return problems.sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level]);
}

/**
 * The first-seen times to store with a probe: a condition still standing
 * keeps the time it was first seen, one that cleared drops it, a new one
 * starts now.
 */
export function nextSince(
  facts: BoxOsFacts,
  prev: BoxOsSince | null,
  now: number,
): BoxOsSince {
  const caddy =
    facts.caddy.kind === "installed" &&
    facts.caddy.installed !== facts.caddy.candidate;
  // A list that could not be read says nothing about whether they cleared.
  const securitySeen =
    facts.updates.kind === "unreadable"
      ? (prev?.securitySeen ?? {})
      : Object.fromEntries(
          facts.updates.security.map((p) => [p, prev?.securitySeen[p] ?? now]),
        );
  return {
    securitySeen,
    caddySince: caddy ? (prev?.caddySince ?? now) : null,
  };
}

/** The worst level among `problems`, or `ok` when none. */
export function worstLevel(
  problems: readonly BoxOsProblem[],
): BoxOsLevel | "ok" {
  return problems[0]?.level ?? "ok";
}
