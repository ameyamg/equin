import { QUESTION_WAITING_FOR } from "@plugins/conversations/core";
import { conversationStatusChanged } from "@plugins/tasks/plugins/tasks-core/server";
import { watchSource } from "@plugins/tasks/plugins/orchestration/plugins/watch/machine";
import { grantOf } from "@plugins/tasks/plugins/orchestration/plugins/mandate/server";
import { reportRequired } from "@plugins/tasks/plugins/outcome-report/plugins/capability/core";
import {
  outcomeReportHandedBack,
  outcomeReportRestingOnUser,
} from "../../server/internal/tables-events";

/**
 * What a watcher is told to do about an agent resting on the user: nothing.
 * Woken by it, a supervisor read the worker's question as its own to decide
 * and messaged the answer in (conv-1796866859-wx47uy answering
 * conv-1796899488-riksnn, 2026-12-10), so the user never got to.
 */
export const USER_OWNS_IT =
  "The user answers this in that agent's conversation, not you: don't decide it, and don't message the agent about it. Carry on with the rest of your tree.";

/** A handed-back run reaches whoever watches its task: `reported`, its
 * summary the agent's whole last message. */
export const outcomeReportWatchSource = watchSource({
  id: "outcome-report",
  on: outcomeReportHandedBack,
  toEvents: (p) => [
    {
      kind: "reported",
      taskId: p.taskId,
      actorConversationId: p.conversationId,
      summary: `last message:\n${p.body}`,
    },
  ],
});

/** An agent whose runs are handed back that starts waiting on its
 * AskUserQuestion reaches whoever watches its task once: `asking` — it is
 * blocked on the user, not done. Any other conversation's question is the
 * user's own exchange, not news for a watcher. */
export const askingWatchSource = watchSource({
  id: "outcome-report.asking",
  on: conversationStatusChanged,
  toEvents: async (p) =>
    p.taskId !== null &&
    p.waitingFor === QUESTION_WAITING_FOR &&
    p.previousWaitingFor !== QUESTION_WAITING_FOR &&
    (await grantOf(reportRequired, p.conversationId)) !== null
      ? [
          {
            kind: "asking",
            taskId: p.taskId,
            actorConversationId: p.conversationId,
            summary: `asks the user (AskUserQuestion) and waits for their answer. ${USER_OWNS_IT}`,
          },
        ]
      : [],
});

/** An agent that ends a turn on `turn_for({ to: "user" })` reaches whoever
 * watches its task once per such turn: `waiting-on-user`, naming what it
 * waits for — every time, not only when its subtree happens to go quiet. */
export const restingOnUserWatchSource = watchSource({
  id: "outcome-report.resting-on-user",
  on: outcomeReportRestingOnUser,
  toEvents: (p) => [
    {
      kind: "waiting-on-user",
      taskId: p.taskId,
      actorConversationId: p.conversationId,
      summary: `waits on the user: ${p.awaiting}. ${USER_OWNS_IT}`,
    },
  ],
});
