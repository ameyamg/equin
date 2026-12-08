import type { ReactElement } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import { useDateFormatter } from "@plugins/fields/plugins/date/plugins/format/web";
import type {
  SetItemProps,
  SetRows,
} from "@plugins/shell/plugins/health-report/web";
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

/**
 * The health report's open privileged windows: one `info` row per open grant
 * (a box window, a main write window, live account writes) — fine, and worth
 * knowing while it lasts. Grants live on main, so a worktree's set is empty
 * and draws nothing.
 */
export function useOpenWindowRows(): SetRows {
  const read = useLive(privilegedGrants, { where: { state: "open" } });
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
          status: {
            state: "info",
            summary: `${grant.expiresAt === null ? "Open" : `Open until ${fmt.time(new Date(grant.expiresAt))}`} · ${grant.reason}`,
          },
        })),
      };
  }
}

/** Expanded: the grant's card (its writes so far, Close now). */
export function OpenWindowDetail({ rowKey }: SetItemProps): ReactElement {
  return <GrantCard grantId={rowKey} />;
}
