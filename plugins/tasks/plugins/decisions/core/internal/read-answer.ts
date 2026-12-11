import { formatTagLine, parseTagLine } from "@plugins/page/plugins/editor/core";
import { DECISION_STATES, type DecisionState } from "./fields";
import type { FullDecision, FullExchange } from "./full-decision";
import { DECISION_TAB_OPTIONS } from "./tab";

/*
 * `read_decision`'s answer: written by the tool (and by a `<task-decisions>`
 * block's projection, which excerpts the same lines) and read back by the
 * transcript viewer, from this one place so the two cannot drift.
 */

/** A UTC instant to the minute, as `<page-meta>` spells its times. */
export function minute(at: Date): string {
  return `${at.toISOString().slice(0, 16)}Z`;
}

/** A decision's state in words: `other` carries its own. */
export function stateWord(
  d: Pick<FullDecision, "state" | "stateLabel">,
): string {
  return d.state === "other" ? `other: ${d.stateLabel ?? ""}` : d.state;
}

/** The inverse of {@link stateWord}; null for a word it never writes. */
export function readStateWord(
  word: string,
): { state: DecisionState; stateLabel: string | null } | null {
  if (word.startsWith("other: "))
    return { state: "other", stateLabel: word.slice("other: ".length) };
  return (DECISION_STATES as readonly string[]).includes(word)
    ? { state: word as DecisionState, stateLabel: null }
    : null;
}

/** One exchange as one self-closing line: who wrote what, when. */
function exchangeLine(e: FullExchange): string {
  const attrs: Record<string, string> = {
    kind: e.kind,
    at: minute(e.createdAt),
  };
  if (e.pick !== null) attrs.pick = e.pick;
  if (e.userText !== null) attrs.user = e.userText;
  if (e.agentText !== null) attrs.agent = e.agentText;
  return formatTagLine("exchange", attrs, true);
}

/** What a `<decision …>` line says about a decision: what it is, where it stands. */
export function decisionAttrs(d: FullDecision): Record<string, string> {
  const attrs: Record<string, string> = {
    id: d.id,
    label: d.label,
    state: stateWord(d),
    where: DECISION_TAB_OPTIONS[d.tab].label,
    opened: minute(d.openedAt),
    question: d.question,
  };
  if (d.fromDecisionId !== null) attrs.from = d.fromDecisionId;
  if (d.outcome !== null) attrs.outcome = d.outcome;
  if (d.closedAt !== null) attrs.closed = minute(d.closedAt);
  return attrs;
}

/**
 * `body` as quoted lines (`> ` per line — the body is the agent's markdown,
 * and a quoted line is inert to every scanner of a page: a fence or a closing
 * tag in it would otherwise change the document around it). Split on every
 * line terminator the parser knows (`\r\n`, `\r`, `\n`), so no quoted line can
 * carry one.
 */
export function quotedLines(body: string): string[] {
  const text = body.replace(/\r\n?/g, "\n").trimEnd();
  if (text.trim() === "") return [];
  return text
    .split("\n")
    .map((line) => (line.trim() === "" ? ">" : `> ${line}`));
}

/** A decision's options as attribute-quoted lines: a key or a text is free text. */
export function optionLines(d: FullDecision): string[] {
  return d.options.map((o) =>
    formatTagLine(
      "option",
      {
        key: o.key,
        text: o.text,
        ...(o.recommended ? { recommended: "true" } : {}),
      },
      true,
    ),
  );
}

/**
 * One decision in full: a `<decision …>` line, its body quoted, its options,
 * its thread, and the closing line — what `read_decision` answers, in the
 * same lines a `<task-decisions>` block's projection excerpts.
 */
export function decisionLines(d: FullDecision): string[] {
  return [
    formatTagLine("decision", decisionAttrs(d), false),
    ...quotedLines(d.body),
    ...optionLines(d),
    ...d.exchanges.map(exchangeLine),
    "</decision>",
  ];
}

/** One exchange of a decision's thread, as {@link readDecisionLines} reads it. */
export interface ReadExchange {
  kind: string;
  at: string;
  pick: string | null;
  user: string | null;
  agent: string | null;
}

/** One decision as {@link readDecisionLines} reads it back. */
export interface ReadDecision {
  id: string;
  label: string;
  state: DecisionState;
  stateLabel: string | null;
  /** The inbox tab's label ("Needs you"). */
  where: string;
  question: string;
  from: string | null;
  outcome: string | null;
  body: string;
  options: { key: string; text: string; recommended: boolean }[];
  exchanges: ReadExchange[];
}

export type ReadDecisionAnswer =
  { kind: "decision"; decision: ReadDecision } | { kind: "text"; text: string };

/**
 * The inverse of {@link decisionLines} joined by newlines — `read_decision`'s
 * answer. A text it does not recognise (a refusal, a not-found) stays text.
 */
export function readDecisionLines(text: string): ReadDecisionAnswer {
  const asText = { kind: "text", text } as const;
  const lines = text.split("\n");
  if (lines.at(-1) !== "</decision>") return asText;
  const head = parseTagLine(lines[0] ?? "");
  if (!head.ok || head.tag.name !== "decision" || head.tag.selfClosing)
    return asText;
  const a = head.tag.attrs;
  const state = readStateWord(a.state ?? "");
  if (
    a.id === undefined ||
    a.label === undefined ||
    a.question === undefined ||
    state === null
  )
    return asText;
  const body: string[] = [];
  const options: ReadDecision["options"] = [];
  const exchanges: ReadExchange[] = [];
  for (const line of lines.slice(1, -1)) {
    if (line === ">" || line.startsWith("> ")) {
      body.push(line.slice(2));
      continue;
    }
    const tag = parseTagLine(line);
    if (!tag.ok || !tag.tag.selfClosing) return asText;
    const t = tag.tag.attrs;
    if (
      tag.tag.name === "option" &&
      t.key !== undefined &&
      t.text !== undefined
    )
      options.push({
        key: t.key,
        text: t.text,
        recommended: t.recommended === "true",
      });
    else if (tag.tag.name === "exchange" && t.kind !== undefined)
      exchanges.push({
        kind: t.kind,
        at: t.at ?? "",
        pick: t.pick ?? null,
        user: t.user ?? null,
        agent: t.agent ?? null,
      });
    else return asText;
  }
  return {
    kind: "decision",
    decision: {
      id: a.id,
      label: a.label,
      ...state,
      where: a.where ?? "",
      question: a.question,
      from: a.from ?? null,
      outcome: a.outcome ?? null,
      body: body.join("\n"),
      options,
      exchanges,
    },
  };
}
