import type { ReactElement } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import { useDateFormatter } from "@plugins/fields/plugins/date/plugins/format/web";
import {
  ownFailure,
  type HealthStatus,
  type SetItemProps,
  type SetRows,
} from "@plugins/shell/plugins/health-report/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import {
  grantTitle,
  privilegedGrants,
  type PrivilegedGrantRow,
} from "../../core";
import { GrantCard } from "./grant-card";

/** The row's title: what the window unlocks, in words the report reads. */
function windowTitle(grant: PrivilegedGrantRow): string {
  switch (grant.kind) {
    case "main.write":
      return "Main write window";
    case "box.window":
      return `Box window · ${grantTitle(grant)}`;
    case "account.write":
      return grantTitle(grant);
  }
}

/** What the row says about one grant it lists (asking, or open). */
function windowStatus(
  grant: PrivilegedGrantRow,
  time: (d: Date) => string,
): HealthStatus {
  if (grant.state === "requested")
    // The agent is blocked on the user's Touch ID: amber until approved or
    // denied (not acknowledgeable — the request is the thing to answer).
    return {
      state: "attention",
      title: `${windowTitle(grant)} · waiting for your Touch ID`,
      summary: grant.reason,
      causedBy: ownFailure,
    };
  const until =
    grant.expiresAt === null
      ? "Open"
      : `Open until ${time(new Date(grant.expiresAt))}`;
  return {
    state: "info",
    summary: `${until} · ${grant.reason}`,
    // Marked on the dot: an agent holds a privileged window right now.
    marks: [
      {
        id: `privileged-window:${grant.id}`,
        icon: symbol("shield"),
        label: `${windowTitle(grant)} · ${until}`,
      },
    ],
  };
}

/**
 * The health report's privileged windows: one row per grant an agent is
 * waiting on (`attention` — your Touch ID is asked for) or holds open (`info`,
 * with a shield mark on the dot while it lasts). Expanded, each is its
 * GrantCard (Approve / Deny, or the writes so far and Close now). Grants live
 * on main, so a worktree's set is empty and draws nothing.
 */
export function useOpenWindowRows(): SetRows {
  const read = useLive(privilegedGrants, {
    where: { state: { in: ["requested", "open"] } },
  });
  const fmt = useDateFormatter();
  switch (read.status) {
    case "loading":
      return { kind: "pending" };
    case "error":
      return { kind: "error", summary: read.error.message };
    case "ready":
      return {
        kind: "ready",
        rows: read.data.map((grant) => ({
          key: grant.id,
          title: windowTitle(grant),
          status: windowStatus(grant, (d) => fmt.time(d)),
        })),
      };
  }
}

/** Expanded: the grant's card (Approve / Deny, or its writes so far and Close now). */
export function OpenWindowDetail({ rowKey }: SetItemProps): ReactElement {
  return <GrantCard grantId={rowKey} />;
}
