import type { MainWriteWatchEvent } from "../../core";
import { USER_AGENT_MAX } from "../../core";

/** The row one event inserts (or, on a known key, bumps). Pure. */
export function watchRow(event: MainWriteWatchEvent): {
  key: string;
  method: string;
  route: string;
  caller: MainWriteWatchEvent["caller"];
  userAgent: string | null;
  count: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
  lastPath: string;
} {
  const userAgent =
    event.userAgent === null ? null : event.userAgent.slice(0, USER_AGENT_MAX);
  return {
    // JSON of the tuple: unambiguous, and a missing user agent (null) stays
    // apart from an empty one ("").
    key: JSON.stringify([event.method, event.route, event.caller, userAgent]),
    method: event.method,
    route: event.route,
    caller: event.caller,
    userAgent,
    count: 1,
    firstSeenAt: event.at,
    lastSeenAt: event.at,
    lastPath: event.path,
  };
}
