import type { DecisionState } from "./fields";
import { readStateWord } from "./read-answer";
import { DECISION_TAB_OPTIONS, type DecisionTab } from "./tab";

/*
 * `list_decisions`' answer: written by the tool and read back by the
 * transcript viewer, from this one place so the two cannot drift.
 */

/** One decision as `list_decisions` lists it. */
export interface ListedDecision {
  id: string;
  label: string;
  state: DecisionState;
  stateLabel: string | null;
  question: string;
  outcome: string | null;
  tab: DecisionTab;
  pendingQuestions: number;
  /** What the user last sent on it (an answer, a question, a kept answer). */
  lastFromUser: {
    kind: string;
    pick: string | null;
    text: string | null;
  } | null;
}

const NONE = "Your task has no decisions.";

/** `list_decisions`' answer. */
export function formatDecisionList(
  rows: readonly ListedDecision[],
  { hiddenClosed }: { hiddenClosed: number },
): string {
  const lines = rows.map(renderLine);
  if (hiddenClosed > 0)
    lines.push(`+${hiddenClosed} closed (pass \`all: true\` to list them).`);
  if (lines.length === 0) return NONE;
  return lines.join("\n");
}

function renderLine(d: ListedDecision): string {
  const state = d.state === "other" ? `other: ${d.stateLabel}` : d.state;
  const where = DECISION_TAB_OPTIONS[d.tab].label;
  const head = `${d.label} (${d.id}) · ${state} · ${where} — ${d.question}`;
  const parts = [head];
  if (d.outcome !== null) parts.push(`outcome: ${d.outcome}`);
  if (d.pendingQuestions > 0)
    parts.push(
      `${d.pendingQuestions} question${d.pendingQuestions === 1 ? "" : "s"} waiting for your reply`,
    );
  const u = d.lastFromUser;
  if (u !== null) {
    const what =
      u.kind === "answer"
        ? `picked ${u.pick}`
        : u.kind === "recorded"
          ? u.pick !== null
            ? `chose ${u.pick} (kept, not sent)`
            : "left a note (kept, not sent)"
          : "asked";
    parts.push(`user last ${what}${u.text ? `: "${u.text}"` : ""}`);
  }
  return parts.join(" · ");
}

/** One line of `list_decisions`' answer, read back. */
export interface ListedDecisionLine {
  id: string;
  label: string;
  state: DecisionState;
  stateLabel: string | null;
  /** The inbox tab's label ("Needs you"). */
  where: string;
  question: string;
  /** What follows the question (outcome, waiting questions, the user's last word), in the tool's words. */
  notes: string[];
}

export type ReadDecisionList =
  | { kind: "list"; decisions: ListedDecisionLine[]; hiddenClosed: number }
  | { kind: "text"; text: string };

const WHERE = Object.values(DECISION_TAB_OPTIONS)
  .map((t) => t.label)
  .join("|");
const LINE_RE = new RegExp(
  `^(.+?) \\((dec-\\S+)\\) · (.+?) · (${WHERE}) — (.*)$`,
);
/** Where a line's notes start: the parts {@link renderLine} appends. */
const NOTE_RE =
  / · (?=outcome: |\d+ questions? waiting for your reply|user last )/;
const HIDDEN_RE = /^\+(\d+) closed \(pass `all: true` to list them\)\.$/;

/** The inverse of {@link formatDecisionList}; a text it does not recognise stays text. */
export function readDecisionList(text: string): ReadDecisionList {
  if (text === NONE) return { kind: "list", decisions: [], hiddenClosed: 0 };
  const decisions: ListedDecisionLine[] = [];
  let hiddenClosed = 0;
  for (const line of text.split("\n")) {
    const hidden = HIDDEN_RE.exec(line);
    if (hidden) {
      hiddenClosed = Number(hidden[1]);
      continue;
    }
    const m = LINE_RE.exec(line);
    const state = m ? readStateWord(m[3]!) : null;
    if (m === null || state === null) return { kind: "text", text };
    const [question = "", ...notes] = m[5]!.split(NOTE_RE);
    decisions.push({
      label: m[1]!,
      id: m[2]!,
      ...state,
      where: m[4]!,
      question,
      notes,
    });
  }
  return { kind: "list", decisions, hiddenClosed };
}
