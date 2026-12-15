import {
  ownFailure,
  type HealthStatus,
} from "@plugins/shell/plugins/health-report/core";

/**
 * The path a mail takes, in order, as the Email row draws it: the site that
 * sends (equin.ai's notifications), the provider that sends for it (Resend),
 * the domain's MX record, the forwarder it points at (Cloudflare Email
 * Routing), the mailbox it lands in (Gmail — Inbox or Spam), the app that
 * reads it (the Mail app).
 *
 * A closed list in data, not a slot order: a mail's path is a fact, not a
 * layout. Each step's facts are contributed by the plugin that owns them
 * (`EmailFlow.Hop`); the row knows none of them.
 */
export const EMAIL_HOP_IDS = [
  "site",
  "resend",
  "mx",
  "routing",
  "gmail",
  "mailapp",
] as const;

export type EmailHopId = (typeof EMAIL_HOP_IDS)[number];

/** What a step can be — the report's levels, read as a step of the path. */
export type EmailHopLevel = "ok" | "info" | "attention" | "critical";

/**
 * One step's verdict, as its owner reads it.
 *
 * - `absent` — the step is not on this host's path (no deployed site sends
 *   mail here): not drawn, not counted.
 * - `pending` — not known yet: drawn grey and pulsing, the row "Checking…"
 *   (or the step's `note`, when it says what is being checked — "Checking
 *   again — sent 4:12 PM").
 * - `unknown` — known to be unreadable now ("Never reached", "Can't look"):
 *   grey and still; never green.
 * - a level — `note` is the line under the step's name; `summary` is the
 *   row's line when this step is the one that explains it (the cause of a
 *   failure, or the ok line that vouches for the whole path); `impact` is the
 *   people the state affects ("1 visitor message not notified").
 */
export type EmailHopStatus =
  | { level: "absent" }
  | { level: "pending"; note?: string }
  | { level: "unknown"; note: string; role?: string; summary?: string }
  | EmailHopVerdict;

/** A step whose level is known. */
export interface EmailHopVerdict {
  level: EmailHopLevel;
  note: string;
  role?: string;
  summary?: string;
  title?: string;
  impact?: string;
  transitioning?: boolean;
}

type BrokenVerdict = EmailHopVerdict & { level: "attention" | "critical" };

/** One step as the row draws it: its id, name, and its owner's verdict. */
export interface EmailHopEntry {
  hop: EmailHopId;
  name: string;
  status: EmailHopStatus;
}

/** How one drawn step sits on the path. */
export interface EmailFlowStep extends EmailHopEntry {
  /** The rail above this step's node is green: every step up to it is ok. */
  passed: boolean;
  /** This step carries the diagnosis (its owner's callout). */
  focus: boolean;
}

/** The Email row: its verdict and the steps it draws, in path order. */
export interface EmailFlow {
  status: HealthStatus;
  steps: EmailFlowStep[];
  /** Every distinct impact line, in path order. */
  impacts: string[];
}

function isBroken(s: EmailHopStatus): s is BrokenVerdict {
  return s.level === "attention" || s.level === "critical";
}

function isUnread(s: EmailHopStatus): boolean {
  return s.level === "unknown" || s.level === "pending";
}

/**
 * The step that carries the diagnosis: the LAST broken step before the first
 * step that could not be read (or before the end, when every step was read),
 * else the first broken step (a break only after an unread step).
 *
 * A failure upstream leaves every later step unread ("Never reached"), so the
 * last broken step before that is the cause — a bounce shows at Resend, but
 * the MX or the forwarding rule that refused it is why. With nothing unread
 * after a break (Gmail filing to Spam, the Mail app disconnected after an
 * unreadable Gmail step) the first broken step is the cause.
 */
export function focusIndex(statuses: readonly EmailHopStatus[]): number {
  const firstUnread = statuses.findIndex(isUnread);
  const before = firstUnread === -1 ? statuses.length : firstUnread;
  for (let i = before - 1; i >= 0; i--) if (isBroken(statuses[i]!)) return i;
  return statuses.findIndex(isBroken);
}

/**
 * The Email row from its steps (in any order — they are put in path order).
 *
 * - **Level**: the worst broken step; else `unknown` while a step cannot be
 *   read (a step not known yet pulses, "Checking…"); else `info` while a
 *   step is work in progress; else ok. An unread step BEHIND a break does not
 *   grey the row: the break explains it.
 * - **Rail**: green up to the first step that is not ok.
 * - **Summary**: the focus step's; else the first unread step's; else the
 *   first ok summary along the path (the step that vouches for the rest —
 *   the round trip, when the site's canary runs).
 * - No step drawn at all: `absent` (nothing to report on this host).
 */
export function emailFlow(entries: readonly EmailHopEntry[]): EmailFlow {
  const ordered = EMAIL_HOP_IDS.flatMap((id) =>
    entries.filter((e) => e.hop === id && e.status.level !== "absent"),
  );
  const statuses = ordered.map((e) => e.status);
  const focus = focusIndex(statuses);
  let passed = true;
  const steps = ordered.map((e, i): EmailFlowStep => {
    const step = {
      ...e,
      passed: passed && e.status.level === "ok",
      focus: i === focus,
    };
    if (e.status.level !== "ok") passed = false;
    return step;
  });
  const impacts: string[] = [];
  for (const s of statuses) {
    if ("impact" in s && s.impact !== undefined && !impacts.includes(s.impact))
      impacts.push(s.impact);
  }
  return { status: rowStatus(ordered, focus), steps, impacts };
}

function rowStatus(
  ordered: readonly EmailHopEntry[],
  focus: number,
): HealthStatus {
  if (ordered.length === 0) return { state: "absent" };
  const statuses = ordered.map((e) => e.status);
  const broken = statuses.filter(isBroken);
  const f = statuses[focus];
  if (f !== undefined && isBroken(f)) {
    const worst = broken.some((s) => s.level === "critical")
      ? "critical"
      : "attention";
    return {
      state: worst,
      causedBy: ownFailure,
      summary: f.summary ?? `${ordered[focus]!.name}: ${f.note}`,
      ...(f.title !== undefined ? { title: f.title } : {}),
    };
  }
  if (statuses.some((s) => s.level === "pending")) {
    // The first step that says what is being checked speaks for the row.
    const said = statuses.find(
      (s): s is { level: "pending"; note: string } =>
        s.level === "pending" && s.note !== undefined,
    );
    return said === undefined
      ? { state: "unknown" }
      : { state: "unknown", summary: said.note };
  }
  const unread = statuses.find((s) => s.level === "unknown");
  if (unread !== undefined && unread.level === "unknown") {
    return { state: "unknown", summary: unread.summary ?? unread.note };
  }
  const known = statuses.filter(
    (s): s is EmailHopVerdict => s.level === "ok" || s.level === "info",
  );
  const info = known.find((s) => s.level === "info");
  if (info !== undefined) {
    return {
      state: "info",
      summary: info.summary ?? info.note,
      ...(info.transitioning === true ? { transitioning: true } : {}),
    };
  }
  const vouching = known.find((s) => s.summary !== undefined);
  return { state: "ok", summary: vouching?.summary ?? known[0]!.note };
}
