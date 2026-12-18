import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { db, type DbExecutor } from "@plugins/database/server";
import { taskIdKind } from "@plugins/tasks/plugins/task-ids/core";
import {
  DecisionAnswers,
  type DecisionAnswerLookup,
} from "@plugins/tasks/plugins/task-request/server";
import { decisionIdKind, type DecisionOption } from "../../core";
import { _decisionExchanges, _decisions } from "./tables";

/** The thread kinds that carry the user's pick: an answer, and one kept for a
 *  finished agent. A note alone (`question`) may ask "why?" — not an ask. */
const PICK_EXCHANGE_KINDS = ["answer", "recorded"] as const;

/**
 * The user's latest pick on decision `ref` (its id, or a label of task
 * `taskId`) — what an agent cites as `add_task`'s `user_request.decision`
 * (tasks/task-request). Only a decision of the filer's own task: another
 * task's answer is not this filer's to relay.
 */
export async function latestUserAnswer(
  ref: string,
  taskId: string,
  exec: DbExecutor = db,
): Promise<DecisionAnswerLookup> {
  const task = taskIdKind.parse(taskId);
  const [decision] = await exec
    .select({
      id: _decisions.id,
      taskId: _decisions.taskId,
      label: _decisions.label,
      options: _decisions.options,
    })
    .from(_decisions)
    .where(
      decisionIdKind.is(ref)
        ? eq(_decisions.id, ref)
        : and(eq(_decisions.taskId, task), eq(_decisions.label, ref)),
    )
    .limit(1);
  if (decision === undefined)
    return {
      kind: "refused",
      message: `no decision ${JSON.stringify(ref)} on your task (${taskId}).`,
    };
  if (decision.taskId !== task)
    return {
      kind: "refused",
      message: `${decision.id} belongs to ${decision.taskId}, not to your task (${taskId}): cite a decision your own task asked.`,
    };
  const [answer] = await exec
    .select({
      id: _decisionExchanges.id,
      pick: _decisionExchanges.pick,
      userText: _decisionExchanges.userText,
    })
    .from(_decisionExchanges)
    .where(
      and(
        eq(_decisionExchanges.decisionId, decision.id),
        inArray(_decisionExchanges.kind, [...PICK_EXCHANGE_KINDS]),
        isNotNull(_decisionExchanges.pick),
      ),
    )
    .orderBy(desc(_decisionExchanges.createdAt))
    .limit(1);
  if (answer === undefined)
    return {
      kind: "refused",
      message: `the user has not picked an option of ${decision.label} (${decision.id}) yet (a note alone is not an answer you can cite).`,
    };
  return {
    kind: "found",
    decisionId: decision.id,
    label: decision.label,
    exchangeId: answer.id,
    words: answerWords(answer, decision.options, decision.id),
  };
}

/** The user's answer in words: the option picked (its sentence), then the
 *  note. */
function answerWords(
  answer: { pick: string | null; userText: string | null },
  options: readonly DecisionOption[],
  decisionId: string,
): string {
  const option =
    answer.pick === null
      ? undefined
      : options.find((o) => o.key === answer.pick);
  const picked =
    answer.pick === null
      ? null
      : `picked ${answer.pick}${option === undefined ? "" : ` (${option.text})`}`;
  const note = answer.userText?.trim() ?? "";
  const parts = [picked, note === "" ? null : note].filter(
    (p): p is string => p !== null,
  );
  if (parts.length === 0)
    throw new Error(
      `decision ${decisionId}: a user exchange with no pick and no note`,
    );
  return parts.join(" — ");
}

export const decisionAnswerSource = DecisionAnswers({
  id: "decisions",
  latestUserAnswer: (ref, taskId) => latestUserAnswer(ref, taskId),
});
