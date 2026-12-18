import { useLive } from "@plugins/network/plugins/live/web";
import {
  mapResource,
  type ResourceResult,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import type { Counts } from "@plugins/primitives/plugins/app-shell/plugins/nav-count/core";
import { decisionsList } from "@plugins/tasks/plugins/decisions/core";
import { INBOX_TABS } from "./decisions-view";

/**
 * The Decisions entry's count: how many decisions wait on the user (the
 * Inbox tab's: Needs you and FYI) — one grouping of the derived `tab`, the
 * only attention signal (no bell). Nothing at zero; the shell draws a failed
 * read as a `!` and nothing while it loads.
 */
export function useNeedsYouCount(): ResourceResult<Counts> {
  const groups = useLive(decisionsList, { groupBy: "tab" });
  return mapResource(groups, (data) => {
    const tabs: readonly string[] = INBOX_TABS;
    const n = data.reduce(
      (sum, g) => (tabs.includes(g.value as string) ? sum + g.count : sum),
      0,
    );
    return n === 0 ? [] : n;
  });
}
