import type { DbExecutor } from "@plugins/database/server";
import {
  findLaunchTurnSaying,
  findUserTurnSaying,
} from "@plugins/conversations/plugins/turn-ledger/server";
import type { UserRequestCitation, UserRequestEvidence } from "../../core";
import { tasksUserRequest } from "./tables";
import { DecisionAnswers } from "./decision-answers";
import { findPersonWordsSaying } from "./person-words";

/** A user request the server found, ready to record with the task. */
export interface VerifiedUserRequest {
  conversationId: string;
  evidence: UserRequestEvidence;
  words: string;
}

/**
 * Check an agent's claim that the user asked for the task it is filing,
 * before anything is written. `said`: a turn the user wrote in the filing
 * conversation holds those words — or its launch prompt does, and a person
 * typed them for the filer's task (`task_request_person_words`: the launch
 * row alone does not say whether a person or the app wrote the prompt). `decision`: a decision of the filer's task
 * holds an answer of the user's. Throws with what was looked for when it is
 * not there — the claim is refused, never recorded on the agent's word.
 */
export async function verifyUserRequest(
  citation: UserRequestCitation,
  filer: { conversationId: string; taskId: string },
): Promise<VerifiedUserRequest> {
  if ("said" in citation) {
    const turn = await findUserTurnSaying(filer.conversationId, citation.said);
    if (turn !== null)
      return {
        conversationId: filer.conversationId,
        evidence: { kind: "turn", turnId: turn.id },
        words: citation.said,
      };
    const launched = await saidInPersonLaunch(filer, citation.said);
    if (launched !== null)
      return {
        conversationId: filer.conversationId,
        evidence: { kind: "launch", ...launched },
        words: citation.said,
      };
    throw new Error(
      `\`user_request.said\`: no message the user wrote in this conversation (${filer.conversationId}) contains ${JSON.stringify(citation.said)}, nor words they typed into your task's prompt. Quote the user's own words verbatim from a message they typed here, or from your task's prompt where they typed it — not a template around it, a supervisor's message, an event, your question's options, or your summary. If the user did not ask for this task here, drop \`user_request\`: the task is recorded as yours.`,
    );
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

/**
 * The launch prompt of the filing conversation holds `said`, and a person
 * typed those words for the filer's task — both, so neither an app template
 * the conversation was launched with nor words typed for the task that never
 * reached this agent count alone.
 */
async function saidInPersonLaunch(
  filer: { conversationId: string; taskId: string },
  said: string,
): Promise<{ turnId: string; personWordsId: string } | null> {
  const launch = await findLaunchTurnSaying(filer.conversationId, said);
  if (launch === null) return null;
  const typed = await findPersonWordsSaying(filer.taskId, said);
  if (typed === null) return null;
  return { turnId: launch.id, personWordsId: typed.id };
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
