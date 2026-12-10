/** Whom a turn is for — outcome-report's `TURN_ADDRESSEES`, spelled here so
 *  this plain-data plugin (kept where outcome-report is not, e.g. the demo)
 *  imports nothing of it; tsc checks the tool's `to` against it. */
type TurnAddressee = "user" | "supervisor";

/**
 * The text of `turn_for`'s answer, written by its tool and read back by the
 * transcript viewer, from this one place so the two cannot drift. A text the
 * reader does not recognise stays text.
 */
export type TurnForAnswer =
  /** Recorded: the turn is for `to`. */
  | { kind: "noted"; to: TurnAddressee }
  /** `user` without `awaiting`: nothing recorded. */
  | { kind: "not-recorded" };

export type ReadTurnForAnswer = TurnForAnswer | { kind: "text"; text: string };

/**
 * The choice is defined by what is pending, not by whom the message answers:
 * an agent replying to the user's request reads its turn as "for the user"
 * even when nothing waits on them, and the conversation then sits open with
 * nobody told (conv-1795650215-x3qqxv, ~10 h). So `user` must name the reply
 * or decision it waits for (`awaiting`) — an agent with nothing pending has
 * nothing honest to write there — and every other turn is handed back.
 */
const NOTED: Record<TurnAddressee, string> = {
  user: "Noted: you are waiting on the user. End your turn with the question or decision you named; nobody else is told until the user answers. If nothing you do next needs their answer, call this again with `supervisor`.",
  supervisor:
    "Noted: this turn is handed back. Your last message of it is your report to whoever started you — what you did, what is left, what they must know — even when it also answers the user. End your turn with it.",
};

const NOT_RECORDED =
  "Not recorded: `user` means you are waiting on the user's reply or decision, so name it in `awaiting`. If nothing is pending on them (the work is done, or you are blocked on someone else), call this with `supervisor`. Any earlier choice you made this turn still stands.";

export function formatTurnForAnswer(answer: TurnForAnswer): string {
  return answer.kind === "noted" ? NOTED[answer.to] : NOT_RECORDED;
}

export function readTurnForAnswer(text: string): ReadTurnForAnswer {
  if (text.startsWith("Noted: this turn is handed back"))
    return { kind: "noted", to: "supervisor" };
  if (text.startsWith("Noted: you are waiting on the user"))
    return { kind: "noted", to: "user" };
  if (text.startsWith("Not recorded:")) return { kind: "not-recorded" };
  return { kind: "text", text };
}
