import type { DecisionOption, DecisionState } from "./fields";
import type { DecisionTab } from "./tab";

/** One exchange of a decision's thread, as a reader of the record sees it. */
export interface FullExchange {
  kind: "answer" | "question" | "update" | "recorded";
  pick: string | null;
  userText: string | null;
  agentText: string | null;
  createdAt: Date;
  agentAt: Date | null;
}

/** One decision in full: what it says, where it stands, its whole thread. */
export interface FullDecision {
  id: string;
  label: string;
  state: DecisionState;
  stateLabel: string | null;
  tab: DecisionTab;
  question: string;
  body: string;
  options: readonly DecisionOption[];
  fromDecisionId: string | null;
  outcome: string | null;
  openedAt: Date;
  closedAt: Date | null;
  exchanges: FullExchange[];
}
