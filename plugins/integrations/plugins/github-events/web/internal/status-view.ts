import type {
  ResourceResult,
  ResourceUnavailable,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  ownFailure,
  type HealthStatus,
} from "@plugins/shell/plugins/health-report/web";
import { unreachableStatus } from "@plugins/infra/plugins/health/plugins/internet/core";
import type { UnreachableFailure } from "@plugins/packages/plugins/unreachable/core";
import type { ForwarderStatus, GitHubEventsStatus } from "../../core";

/** One read as `useLive` hands it back — a value read may be `unavailable`. */
export type Read<T> = ResourceResult<T> | ResourceUnavailable;

function repoWord(n: number): string {
  return `${n} ${n === 1 ? "repo" : "repos"}`;
}

/** "equinai/equin: <why>" for the forwarders in `state`. */
function named(fs: readonly ForwarderStatus[]): string {
  return fs
    .map((f) => (f.detail === null ? f.repo : `${f.repo}: ${f.detail}`))
    .join(" · ");
}

/**
 * The failure that explains every reconnecting forwarder at once — each one's
 * start never reached GitHub — as the newest of them (they die together
 * when the machine goes offline, and a row has one time to fold by); `null`
 * when one of them died for a reason of its own.
 */
function newestDial(fs: readonly ForwarderStatus[]): UnreachableFailure | null {
  let newest: UnreachableFailure | null = null;
  for (const f of fs) {
    if (f.dial === null) return null;
    if (newest === null || f.dial.at > newest.at) newest = f.dial;
  }
  return newest;
}

/**
 * The GitHub events row. Absent wherever no forwarder is meant to run (not
 * the publisher, or no computer); `attention` while it cannot be set up or a
 * forwarder stopped; pulsing while one (re)connects — caused by the internet
 * when none of them reached GitHub; `ok` once GitHub pinged every one.
 */
export function githubEventsHealth(
  read: Read<GitHubEventsStatus>,
): HealthStatus {
  if (read.status === "unavailable") return { state: "absent" };
  if (read.status === "loading") return { state: "unknown" };
  if (read.status === "error")
    return { state: "unknown", summary: "Couldn't read the GitHub forwarders" };
  const status = read.data;
  switch (status.kind) {
    case "off":
      return { state: "absent" };
    case "not-set-up":
      return {
        state: "attention",
        causedBy: ownFailure,
        title: "GitHub events not set up",
        summary:
          status.fix === null
            ? `Not set up: ${status.reason}`
            : `Not set up: ${status.reason} — run \`${status.fix}\``,
      };
    case "on":
      break;
  }
  const fs = status.forwarders;
  const failed = fs.filter((f) => f.state === "failed");
  if (failed.length > 0)
    return {
      state: "attention",
      causedBy: ownFailure,
      title: "GitHub events stopped",
      summary: `Forwarder gave up — ${named(failed)}`,
    };
  const reconnecting = fs.filter((f) => f.state === "reconnecting");
  if (reconnecting.length > 0) {
    const summary = `Reconnecting — ${named(reconnecting)}`;
    const dial = newestDial(reconnecting);
    return dial === null
      ? {
          state: "attention",
          summary,
          transitioning: true,
          causedBy: ownFailure,
        }
      : {
          ...unreachableStatus(dial, { summary, state: "attention" }),
          transitioning: true,
        };
  }
  const connecting = fs.filter((f) => f.state === "connecting");
  if (connecting.length > 0)
    return {
      state: "info",
      summary: `Connecting ${repoWord(connecting.length)}…`,
      transitioning: true,
    };
  return { state: "ok", summary: `Connected · ${repoWord(fs.length)}` };
}
