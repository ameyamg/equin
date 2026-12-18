import { and, eq, inArray, not } from "drizzle-orm";
import { defineRetention } from "@plugins/infra/plugins/retention/server";
import { SETTLED_TURN_STATES } from "../../core";
import { _conversationTurns } from "./tables";
import { USER_WORDS_TURN_KINDS } from "./store";

// A turn is worth keeping while it is still on its way, plus a week to debug
// how it ended. Only rows nothing will move again are swept: a held, typing,
// typed or failed row stays until it settles or its conversation
// is deleted (the FK cascade). Per worktree: the table lives in each fork.
//
// Except the user's own words that reached the agent (an accepted `turn`,
// USER_WORDS_TURN_KINDS): kept for the conversation's life, as the record a claim that "the
// user asked" is checked against (`findUserTurnSaying`, tasks/task-request) —
// a supervisor's conversation runs for weeks, and the ask it files from may be
// its first turn. A few hundred rows a week on main (2026-12-18: 256 in 7
// days), gone with their conversation.
/** The rows the sweep may delete once old enough (exported for its test). */
export const sweepableTurns = and(
  inArray(_conversationTurns.state, [...SETTLED_TURN_STATES]),
  not(
    and(
      inArray(_conversationTurns.kind, [...USER_WORDS_TURN_KINDS]),
      eq(_conversationTurns.state, "accepted"),
    )!,
  ),
)!;

export const conversationTurnsRetention = defineRetention({
  table: _conversationTurns,
  column: "updatedAt",
  ttlDays: 7,
  perWorktree: true,
  where: sweepableTurns,
});
