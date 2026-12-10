import { text } from "drizzle-orm/pg-core";
import { defineTriggerEvent } from "@plugins/infra/plugins/events/server";

export interface OutcomeReportHandedBackPayload {
  taskId: string;
  conversationId: string;
  /** The agent's last message of the run (markdown). */
  body: string;
  [key: string]: unknown;
}

// Emitted when a run is handed back (machine/internal/handback.ts) — whoever
// cares that a run came back (a watcher, an automation's slot) subscribes,
// rather than the hand-back naming them. Filterable by taskId.
export const {
  event: outcomeReportHandedBack,
  table: _outcomeReportHandedBackTriggers,
} = defineTriggerEvent<OutcomeReportHandedBackPayload>({
  name: "outcomeReport.handedBack",
  filters: {
    taskId: text("task_id"),
  },
});

export interface OutcomeReportRestingOnUserPayload {
  taskId: string;
  conversationId: string;
  /** What the agent said it waits on the user for (its `turn_for` `awaiting`). */
  awaiting: string;
  [key: string]: unknown;
}

// Emitted once per turn an agent ends on `turn_for({ to: "user" })`
// (machine/internal/handback.ts): the run is not handed back, and whoever
// watches its task is told it now rests on the user — every time, not only
// when its subtree happens to go quiet.
export const {
  event: outcomeReportRestingOnUser,
  table: _outcomeReportRestingOnUserTriggers,
} = defineTriggerEvent<OutcomeReportRestingOnUserPayload>({
  name: "outcomeReport.restingOnUser",
  filters: {
    taskId: text("task_id"),
  },
});
