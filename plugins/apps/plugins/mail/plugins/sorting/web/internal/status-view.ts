import type {
  ResourceResult,
  ResourceUnavailable,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  ownFailure,
  type HealthStatus,
} from "@plugins/shell/plugins/health-report/web";
import { SORT_WAIT_ATTENTION_MS, type MailSortingStatus } from "../../core";

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/**
 * The "Mail sorting" row (design §2): absent while sorting is off;
 * attention while Claude Code cannot run and mail waits for it, while a
 * message has waited more than 5 minutes, or while some could not be sorted;
 * info (blue, in progress) while mail is being sorted; ok otherwise. While
 * the drain's mail reads wait on the provider's limit (Gmail's per-minute
 * quota), the waiting rows say so.
 */
export function sortingHealth(
  read: ResourceResult<MailSortingStatus> | ResourceUnavailable,
  now: number,
): HealthStatus {
  if (read.status === "unavailable") return { state: "absent" };
  if (read.status === "loading") return { state: "unknown" };
  if (read.status === "error")
    return { state: "unknown", summary: "Couldn't read mail sorting" };
  const s = read.data;
  if (s.kind === "off") return { state: "absent" };
  const stuck = s.waiting + s.failed;
  if (s.claudeBlocked !== null && stuck > 0)
    return {
      state: "attention",
      causedBy: ownFailure,
      title: "Mail sorting waiting",
      summary: `${plural(stuck, "message")} wait to be sorted: ${s.claudeBlocked}. They stay in the Inbox meanwhile.`,
    };
  // Why the drain crawls, when the mail provider's limit holds its reads.
  const why =
    s.readWait === null
      ? ""
      : ` (${s.readWait.charAt(0).toLowerCase()}${s.readWait.slice(1)} to read their mail)`;
  if (
    s.oldestQueuedAt !== null &&
    now - Date.parse(s.oldestQueuedAt) > SORT_WAIT_ATTENTION_MS
  )
    return {
      state: "attention",
      causedBy: ownFailure,
      title: "Mail sorting slow",
      summary: `${plural(s.waiting, "message")} waiting, the oldest for ${Math.round((now - Date.parse(s.oldestQueuedAt)) / 60_000)} min${s.lastError === null ? "" : ` (last error: ${s.lastError})`}${why}`,
    };
  if (s.failed > 0)
    return {
      state: "attention",
      causedBy: ownFailure,
      title: "Mail sorting failed",
      summary: `${plural(s.failed, "message")} could not be sorted${s.lastError === null ? "" : `: ${s.lastError}`}. They stay in the Inbox, marked so; tried again when what the model is asked changes, and — when the call itself failed — when Claude Code is back and once a day.`,
    };
  if (s.waiting > 0)
    return {
      state: "info",
      transitioning: true,
      summary: `Sorting ${plural(s.waiting, "message")}…${why}`,
    };
  return {
    state: "ok",
    summary:
      s.sortedToday === 0
        ? "Up to date"
        : `Up to date — ${plural(s.sortedToday, "message")} sorted by the model today`,
  };
}
