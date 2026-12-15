import type {
  ResourceResult,
  ResourceUnavailable,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  ownFailure,
  type HealthStatus,
} from "@plugins/shell/plugins/health-report/web";
import { unreachableStatus } from "@plugins/infra/plugins/health/plugins/internet/core";
import type { DateFormatter } from "@plugins/fields/plugins/date/plugins/format/core";
import type { MailAccountStatus } from "../../core";

/** One read as `useLive` hands it back — a value read may be `unavailable`. */
export type Read<T> = ResourceResult<T> | ResourceUnavailable;

function clock(iso: string, fmt: DateFormatter): string {
  return fmt.time(new Date(iso));
}

function every(ms: number): string {
  return ms % 60_000 === 0 ? `${ms / 60_000} min` : `${ms / 1000} s`;
}

/** How changes arrive, in words: pushed, or the fallback and why. */
function arrival(
  signal: Extract<MailAccountStatus, { kind: "account" }>["changeSignal"],
): string {
  const { push, ticking, everyMs, idleEveryMs } = signal;
  if (push.kind === "live") return "instant updates (push)";
  const fallback = ticking
    ? `checking every ${every(everyMs)} while Mail is open`
    : idleEveryMs === null
      ? "checked when Mail is opened"
      : `checking every ${every(idleEveryMs)}`;
  switch (push.kind) {
    case "none":
      return fallback;
    case "not-set-up":
      return `${fallback} (instant updates not set up)`;
    case "starting":
      return `${fallback} (instant updates connecting…)`;
    case "down":
      return `${fallback} (instant updates down)`;
  }
}

/**
 * The Mail app's verdict (the Email row's last step). Absent until Mail has
 * been opened with an account (nothing cached, nothing to say); critical
 * while the account needs reconnecting; attention while the last sync step failed, or push is set up but down (changes then come
 * by the slower fallback — caused by the internet when the pull never
 * reached Google); unknown (still) while offline; ok once synced,
 * saying how changes arrive — pushed, or the fallback tick.
 */
export function mailHealth(
  read: Read<MailAccountStatus>,
  fmt: DateFormatter,
): HealthStatus {
  if (read.status === "unavailable") return { state: "absent" };
  if (read.status === "loading") return { state: "unknown" };
  if (read.status === "error")
    return { state: "unknown", summary: "Couldn't read the mail account" };
  return mailHealthOf(read.data, fmt);
}

/** The Mail app's verdict from a known account status (the exhibits' fixtures too). */
export function mailHealthOf(
  s: MailAccountStatus,
  fmt: DateFormatter,
): HealthStatus {
  switch (s.kind) {
    case "none":
      return { state: "absent" };
    case "not-connected":
      // Critical: no new mail arrives at all, and nothing read through the
      // account (the site's mail check) can be checked. The refused grant
      // itself is reported by auth (auth-refresh-failed).
      return {
        state: "critical",
        causedBy: ownFailure,
        title: "Mail not connected",
        summary: `${s.address} needs reconnecting: ${s.message}`,
      };
    case "account":
      break;
  }
  if (s.connection === "offline" || s.syncFailure?.kind === "offline")
    return {
      state: "unknown",
      summary: `Offline — showing cached mail${s.syncedAt === null ? "" : `, synced ${clock(s.syncedAt, fmt)}`}`,
    };
  if (s.syncFailure !== null) {
    const words = {
      state: "attention" as const,
      title: "Mail sync failing",
      summary: `Since ${clock(s.syncFailure.at, fmt)}: ${s.syncFailure.message}`,
    };
    return s.syncFailure.dial === null
      ? { ...words, causedBy: ownFailure }
      : unreachableStatus(s.syncFailure.dial, words);
  }
  const push = s.changeSignal.push;
  if (push.kind === "down") {
    const words = {
      state: "attention" as const,
      title: "Mail instant updates down",
      summary: `Since ${clock(push.since, fmt)}: ${push.message} — ${arrival(s.changeSignal)}`,
    };
    // Never reached Google: folded under the internet cause while the
    // machine is offline, the row's own failure otherwise.
    return push.dial === null
      ? { ...words, causedBy: ownFailure }
      : unreachableStatus(push.dial, words);
  }
  if (s.syncedAt === null)
    return {
      state: "info",
      summary: `${s.address} · first sync…`,
      transitioning: true,
    };
  return {
    state: "ok",
    summary: `${s.address} · synced ${clock(s.syncedAt, fmt)}, ${arrival(s.changeSignal)}`,
  };
}
