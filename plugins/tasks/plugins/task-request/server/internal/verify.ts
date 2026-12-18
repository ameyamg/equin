import type { DbExecutor } from "@plugins/database/server";
import { findUserTurnSaying } from "@plugins/conversations/plugins/turn-ledger/server";
import type { UserRequestCitation, UserRequestEvidence } from "../../core";
import { tasksUserRequest } from "./tables";
import { DecisionAnswers } from "./decision-answers";

/** A user request the server found, ready to record with the task. */
export interface VerifiedUserRequest {
  conversationId: string;
  evidence: UserRequestEvidence;
  words: string;
}

/**
 * Check an agent's claim that the user asked for the task it is filing,
 * before anything is written. `said`: a turn the user wrote in the filing
 * conversation holds those words. `decision`: a decision of the filer's task
 * holds an answer of the user's. Throws with what was looked for when it is
 * not there — the claim is refused, never recorded on the agent's word.
 */
export async function verifyUserRequest(
  citation: UserRequestCitation,
  filer: { conversationId: string; taskId: string },
): Promise<VerifiedUserRequest> {
  if ("said" in citation) {
    const turn = await findUserTurnSaying(filer.conversationId, citation.said);
    if (turn === null)
      throw new Error(
        `\`user_request.said\`: no message the user wrote in this conversation (${filer.conversationId}) contains ${JSON.stringify(citation.said)}. Quote the user's own words verbatim from a message they typed here — not your task's prompt, a supervisor's message, an event, your question's options, or your summary. If the user did not ask for this task here, drop \`user_request\`: the task is recorded as yours.`,
      );
    return {
      conversationId: filer.conversationId,
      evidence: { kind: "turn", turnId: turn.id },
      words: citation.said,
    };
  }

  const sources = DecisionAnswers.getContributions();
  const [source] = sources;
  if (source === undefined || sources.length > 1)
    throw new Error(
      `task-request: expected one DecisionAnswers source, found ${sources.length}`,
    );
  const answer = await source.latestUserAnswer(citation.decision, filer.taskId);
  if (answer.kind === "refused")
    throw new Error(`\`user_request.decision\`: ${answer.message}`);
  return {
    conversationId: filer.conversationId,
    evidence: {
      kind: "decision",
      decisionId: answer.decisionId,
      label: answer.label,
      exchangeId: answer.exchangeId,
    },
    words: answer.words,
  };
}

/** Record a verified request on the task just filed. */
export async function recordUserRequest(
  taskId: string,
  request: VerifiedUserRequest,
  exec?: DbExecutor,
): Promise<void> {
  await tasksUserRequest.upsert(
    taskId,
    {
      conversationId: request.conversationId,
      evidence: request.evidence,
      words: request.words,
    },
    exec,
  );
}
