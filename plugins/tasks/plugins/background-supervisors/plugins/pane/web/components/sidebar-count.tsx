import {
  mapResource,
  type ResourceResult,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import type {
  Count,
  Counts,
} from "@plugins/primitives/plugins/app-shell/plugins/nav-count/core";
import { useSupervisorsSummary } from "../internal/reads";

/**
 * The Supervisors entry's counts: how many supervisor sessions are live (a
 * `live` count: a live dot and the number) and how many tasks wait in every
 * backlog (an `attention` count). Nothing while unknown; nothing to say,
 * nothing drawn.
 */
export function useSupervisorsCount(): ResourceResult<Counts> {
  const summary = useSupervisorsSummary();
  return mapResource(summary, ({ live, waiting }) => {
    const counts: Count[] = [];
    if (live > 0)
      counts.push({
        n: live,
        tone: "live",
        label: `${live} live background supervisor sessions`,
      });
    if (waiting > 0)
      counts.push({
        n: waiting,
        tone: "attention",
        label: `${waiting} tasks in backlogs`,
      });
    return counts;
  });
}
