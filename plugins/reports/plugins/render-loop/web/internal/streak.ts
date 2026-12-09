/**
 * The "sustained" gate's streak, judged on the windowed rate's whole path —
 * not only at the moments a delivery happens to touch the counter.
 *
 * A sliding-window rate only FALLS between deliveries (events age out, none
 * arrive), so its lowest point since the last judgement is the rate a
 * delivery finds when its first record lands (that lowest point plus the one
 * record — exactly what judging each record as it landed read). That is the
 * reading a streak must survive: below the threshold there, the streak broke, however high the
 * delivery's own burst lifts the rate afterwards.
 *
 * Judging only the rate AFTER the whole delivery is booked let a streak
 * survive any silence: a counter nobody touched for 32 h kept its start, and
 * the next single burst big enough to cross the threshold on its own (one
 * React commit's 11 records) read as a loop "sustained" for 32 h
 * (report-1795102621-hbxrrq, equin.ai/foundations). Per-record judging (before
 * 6bd6a9c94c) held this by accident — a burst's first record saw the window
 * empty; per-delivery judging needs it said.
 *
 * @param since the current streak's start, or null when there is none
 * @param atFirstRecord whether the rate was at/above threshold once this
 *   delivery's first record for the counter was booked
 * @param aboveNow whether the rate is at/above threshold after the whole
 *   delivery
 * @param now this delivery's time
 * @returns the streak's start after this delivery, or null when below
 */
export function nextStreakStart(
  since: number | null,
  atFirstRecord: boolean,
  aboveNow: boolean,
  now: number,
): number | null {
  if (!aboveNow) return null;
  if (since === null || !atFirstRecord) return now;
  return since;
}
