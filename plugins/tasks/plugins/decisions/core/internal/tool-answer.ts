/**
 * The text of `open_decision` / `update_decision`'s answer, written by the
 * tools and read back by the transcript viewer, from this one place so the
 * two cannot drift. A text the reader does not recognise stays text.
 */
export type DecisionToolAnswer =
  | { kind: "opened"; label: string; id: string }
  /** `done`: what the update did, in the tool's words ("closed", "noted"…). */
  | {
      kind: "updated";
      label: string;
      id: string;
      state: string;
      done: readonly string[];
    }
  /** `reason`: the repo's refusal reason ("closed-edit"…). */
  | { kind: "refused"; reason: string; message: string };

export type ReadDecisionToolAnswer =
  DecisionToolAnswer | { kind: "text"; text: string };

export function formatDecisionToolAnswer(answer: DecisionToolAnswer): string {
  switch (answer.kind) {
    case "opened":
      return `Opened ${answer.label} (${answer.id}).`;
    case "updated":
      return `Updated ${answer.label} (${answer.id}, ${answer.state})${answer.done.length > 0 ? `: ${answer.done.join(", ")}` : ""}.`;
    case "refused":
      return `Not done (${answer.reason}): ${answer.message}`;
  }
}

export function readDecisionToolAnswer(text: string): ReadDecisionToolAnswer {
  const opened = /^Opened (.+) \((dec-\S+)\)\.$/.exec(text);
  if (opened) return { kind: "opened", label: opened[1]!, id: opened[2]! };
  const updated = /^Updated (.+) \((dec-\S+), ([^)]+)\)(?:: (.*))?\.$/.exec(
    text,
  );
  if (updated)
    return {
      kind: "updated",
      label: updated[1]!,
      id: updated[2]!,
      state: updated[3]!,
      done: updated[4] === undefined ? [] : updated[4].split(", "),
    };
  const refused = /^Not done \(([^)]+)\): ([\s\S]*)$/.exec(text);
  if (refused)
    return { kind: "refused", reason: refused[1]!, message: refused[2]! };
  return { kind: "text", text };
}
