import type { RoundId } from "./id-kinds";

/**
 * The rules agreed with the user (research/2026-12-11-apps-flashcards.md,
 * "Scheduler"). No due counts, no streaks, no timers: a card is either
 * resting or ready, and a round asks what the user chose.
 */

/** How the user answered one card. `far`: "not soon" — known well, ask it much later. */
export const ANSWERS = ["wrong", "right", "far"] as const;
export type Answer = (typeof ANSWERS)[number];

const DAY_MS = 24 * 60 * 60 * 1000;

/** The rest ladder: how long a card rests at step 1, 2, … 6. */
export const REST_LADDER_DAYS = [1, 3, 7, 21, 60, 180] as const;
/** The highest step: a card there rests the ladder's last rung (6 months). */
export const MAX_STEP = REST_LADDER_DAYS.length;
/** How many steps "not soon" climbs. */
export const FAR_STEPS = 3;

/** How long a card rests at `step`. Step 0 (answered right after a miss) rests until tomorrow: one day. */
export function restMs(step: number): number {
  if (!Number.isInteger(step) || step < 0 || step > MAX_STEP)
    throw new Error(`flashcards: no step ${step} on the rest ladder`);
  return (step === 0 ? 1 : REST_LADDER_DAYS[step - 1]!) * DAY_MS;
}

/** What is known of one card in one direction (`flashcards_memory`). */
export interface Memory {
  /** The card's rung on the rest ladder; 0 after a miss. Known (counted on the progress bar) from 1. */
  readonly step: number;
  /** Until when it rests; null while it is waiting to be answered right again (missed, not yet right). */
  readonly restUntil: Date | null;
  readonly lastAnswer: Answer;
  readonly lastAnsweredAt: Date;
  /** The round it was last missed in (Mix asks the last round's misses first). */
  readonly lastMissedRoundId: RoundId | null;
}

export interface AnswerEvent {
  readonly answer: Answer;
  /** Whether this card was already answered wrong earlier in this round. */
  readonly missedThisRound: boolean;
  readonly roundId: RoundId;
  readonly at: Date;
}

/**
 * The card's memory after one answer (`prev` null for a card never answered
 * in this direction):
 * - wrong: step back to 0, no rest (it is back in the round's queue and
 *   stays there until answered right), remembered as missed in this round;
 * - right, first try this round: one step up, rests for that step;
 * - right after a miss this round: rests until tomorrow, step 0;
 * - not soon (`far`): three steps up (capped at the ladder's top), rests for
 *   that step. After a miss in this round it counts as right after a miss:
 *   the card was not known well today.
 */
export function nextMemory(prev: Memory | null, ev: AnswerEvent): Memory {
  const base = {
    lastAnswer: ev.answer,
    lastAnsweredAt: ev.at,
    lastMissedRoundId: prev?.lastMissedRoundId ?? null,
  };
  if (ev.answer === "wrong")
    return { ...base, step: 0, restUntil: null, lastMissedRoundId: ev.roundId };
  if (ev.missedThisRound)
    return { ...base, step: 0, restUntil: restAt(ev.at, 0) };
  const from = prev?.step ?? 0;
  const step = Math.min(MAX_STEP, from + (ev.answer === "far" ? FAR_STEPS : 1));
  return { ...base, step, restUntil: restAt(ev.at, step) };
}

const restAt = (at: Date, step: number) =>
  new Date(at.getTime() + restMs(step));

/** Whether the card's rest is over (a missed card still waiting is ready). */
export function isReady(m: Memory, now: Date): boolean {
  return m.restUntil === null || m.restUntil.getTime() <= now.getTime();
}

/** Whether the card counts as known on the progress bar. */
export const isKnown = (m: Pick<Memory, "step">): boolean => m.step >= 1;
