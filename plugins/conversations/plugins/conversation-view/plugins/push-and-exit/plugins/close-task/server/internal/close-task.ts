import { QUESTION_WAITING_FOR } from "@plugins/conversations/core";
import { requestCleanExit } from "@plugins/conversations/plugins/conversation-view/plugins/push-and-exit/server";
import { latestPersonTurnAt } from "@plugins/conversations/plugins/turn-ledger/server";
import { latestAnswerAt } from "@plugins/conversations/plugins/question-relay/server";
import { decideOnStanding } from "@plugins/tasks/plugins/attempt-work/server";
import { idleAfterHandBack } from "@plugins/tasks/plugins/outcome-report/core";
import { latestHandBackAt } from "@plugins/tasks/plugins/outcome-report/server";
import { taskOwnerAnswer } from "@plugins/tasks/server";
import {
  getConversation,
  listConversationsForDisplay,
} from "@plugins/tasks/plugins/tasks-core/server";
import type { Conversation } from "@plugins/tasks/plugins/tasks-core/core";
import type { CloseTaskAnswer } from "@plugins/tasks/core";

/**
 * `close_task`: a supervisor closes a worker whose run is over, the way the
 * worker's own `exit_clean` would — the same preconditions, the same close,
 * the same settlement (landed work reads `done`, nothing to land is
 * delivered). Incident: task-1796182026-lhks9h reported "nothing left",
 * never called `exit_clean`, and sat `need_action` two days; its supervisor
 * had no way to close it but asking the worker to.
 *
 * It judges and closes the task's LATEST conversation — the one the digest
 * reads — and is refused, nothing written, unless:
 * - no other conversation of the task is open (a task settles only once none
 *   is active, and two closes at once would each see the other active);
 * - that conversation is idle since it handed back (`idleAfterHandBack`: at
 *   rest, waiting on nothing, and the user has not spoken to it since — a
 *   word from them makes the run theirs);
 * - its attempt's standing (`decideOnStanding`) is landed or none: `pending`
 *   (committed but not on `main`, or, with nothing landed, uncommitted
 *   changes in its checkout) keeps the worker open, as a supervisor closing
 *   it could not tell that work was meant to be left behind;
 * - no exit precondition refuses (`requestCleanExit`).
 */
export async function closeTask(
  taskIdInput: string,
  callerConversationId: string,
): Promise<CloseTaskAnswer> {
  const refused = (message: string): CloseTaskAnswer => ({
    kind: "refused",
    message,
  });
  const taskId = taskIdInput.trim();
  const own = (await getConversation(callerConversationId))?.taskId ?? null;
  if (own === null) return refused("your conversation has no task.");
  if (own === taskId)
    return refused(
      `${taskId} is your own task — close yourself with \`exit_clean\`.`,
    );
  const of = await taskOwnerAnswer(callerConversationId, taskId);
  if (of.kind === "not-found") return refused(`no task ${taskId}.`);
  if (of.kind !== "owned")
    return refused(
      `${taskId} is not yours (${of.owner}) — only a task of your own tree can be closed.`,
    );

  // Newest first.
  const all = await listConversationsForDisplay([taskId]);
  const latest = all[0];
  if (latest === undefined || latest.status === "done")
    return { kind: "nothing-to-close", taskId };
  const others = all.slice(1).filter((c) => c.status !== "done");
  if (others.length > 0)
    return refused(
      `${taskId} has other open conversations (${others.map((c) => c.id).join(", ")}) besides its latest (${latest.id}); the task settles only once none is active. Ask the user to close them.`,
    );

  const why = await notClosable(latest);
  if (why !== null) return refused(`${latest.id}: ${why}`);
  const refusals = await requestCleanExit(latest.id);
  if (refusals.length > 0)
    return refused(
      `message the worker (\`message_agent\`) to settle this, or to exit itself:\n\n${refusals.join("\n\n")}`,
    );
  return { kind: "closing", taskId, conversationId: latest.id };
}

/** Why the latest conversation cannot be closed for its worker, or null. */
async function notClosable(c: Conversation): Promise<string | null> {
  if (c.closeRequested)
    return "its close is already under way (it called `exit_clean`, or was closed) — you hear its `settled` event.";
  if (c.waitingFor === QUESTION_WAITING_FOR)
    return "its agent is asking the user a question.";
  const [handedBackAt, turnAt, answerAt] = await Promise.all([
    latestHandBackAt(c.id),
    latestPersonTurnAt(c.id),
    latestAnswerAt(c.id),
  ]);
  const userSpokeAt =
    turnAt === null
      ? answerAt
      : answerAt === null || turnAt > answerAt
        ? turnAt
        : answerAt;
  if (handedBackAt === null)
    return "it has not handed its run back (no report yet) — wait for it, or message it.";
  if (
    !idleAfterHandBack({
      status: c.status,
      waitingFor: c.waitingFor,
      handedBackAt,
      userSpokeAt,
      closeRequested: c.closeRequested,
    })
  )
    return userSpokeAt !== null && userSpokeAt > handedBackAt
      ? "the user has talked to it since it handed back — the run is theirs."
      : `its agent is not idle (${c.status}${c.waitingFor !== null ? `, waiting on ${c.waitingFor}` : ""}) — message it.`;
  const { decision } = await decideOnStanding(c.attemptId, (s) => s);
  if (!decision.resolved)
    return `its work could not be measured (${decision.reason}) — it is not closed blind.`;
  if (decision.value === "pending")
    return "its work has not landed on `main` (commits not pushed, or uncommitted changes in its checkout) — message it.";
  return null;
}
