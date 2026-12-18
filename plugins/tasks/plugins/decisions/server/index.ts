import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { DerivedTable } from "@plugins/database/plugins/derived-tables/server";
import { IdKinds } from "@plugins/ids/server";
import {
  decisionExchangeIdKind,
  decisionIdKind,
  markDecisionSeenEndpoint,
} from "../core";
import { decisionsOpenCapability } from "./internal/capability";
import { decisionAnswerSource } from "./internal/user-request";
import { attachmentLinkContributions } from "./internal/attachment-links";
import { decisionExchangeFacts } from "./internal/facts";
import { decisionHistorySource } from "./internal/history";
import { decisionClosed } from "./internal/tables-events";
import { handleMarkDecisionSeen } from "./internal/seen";
import {
  decisionExchangesServed,
  decisionsListServed,
} from "./internal/resources";
import {
  listDecisionsTool,
  openDecisionTool,
  readDecisionTool,
  updateDecisionTool,
} from "./internal/tools";

export { _decisionExchanges, _decisions } from "./internal/tables";
export {
  decisionClosed,
  _decisionClosedTriggers,
} from "./internal/tables-events";
export type { DecisionClosedPayload } from "./internal/tables-events";
export {
  existingTaskIds,
  readDecisionInFull,
  readTaskDecisionsInFull,
} from "./internal/full-read";
export { handOverDecisions } from "./internal/hand-over";
export type { TaskDecisionsRead } from "./internal/full-read";

export default {
  description:
    "Agent decisions, the record: the decisions table (one per question an agent asks the user, owned by its task, labelled D<n>, in state decision / action / fyi / other / closed with an outcome) and its append-only thread (decision_exchanges: answers, questions and the agent's replies, notes); each decision's thread facts materialized per decision (decision_exchange_facts), from which the decisions.list window derives the inbox tab (needs / answered / fyi / closed) and the new mark; decisions.exchanges, one decision's thread; the decision history source (every edit a version, the closed version pinned before a reopen); and the open_decision / update_decision / list_decisions MCP tools, granted by decisions.open — a supervisor's root only (update_decision edits a decision's question, body and option texts with Edit-style old_string/new_string edits, or rewrites a field whole; a closed decision accepts only notes and replies unless the call reopens it), and read_decision (any agent: one decision of any task in full — body, options, thread — by its id, or a label of the caller's task; what a page's <task-decisions> excerpt points to and what an agent reads before editing); POST /api/decisions/:decisionId/seen stamps seen_at when the user opens one; the decision.closed trigger event, emitted in the transaction of every close (update_decision's, and an answer's); the DecisionAnswers source (task-request): the user's latest answer to a decision of a task, what `add_task`'s `user_request.decision` cites.",
  contributions: [
    IdKinds.Kind({ kind: decisionIdKind }),
    IdKinds.Kind({ kind: decisionExchangeIdKind }),
    ...decisionsListServed.declare,
    ...decisionExchangesServed.declare,
    DerivedTable(decisionExchangeFacts.rollup),
    decisionsOpenCapability,
    ...attachmentLinkContributions,
    decisionAnswerSource,
  ],
  httpRoutes: {
    [markDecisionSeenEndpoint.route]: handleMarkDecisionSeen,
  },
  register: [
    decisionClosed,
    decisionHistorySource,
    openDecisionTool,
    updateDecisionTool,
    listDecisionsTool,
    readDecisionTool,
  ],
} satisfies ServerPluginDefinition;
