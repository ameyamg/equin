import { z } from "zod";

// Who holds the `e2e` slots, in words a waiter is shown.
//
// The pool's slot files are bare flocks, so a browser call or an e2e run that
// queued could only say "waited N s for a browser slot". On 2026-11-22 → 12-06
// 121 e2e runs waited over 30 s (p99 157 s) and nothing named what they
// waited behind: 67 of them (65 % of the wait time) queued behind a run that
// had held its slot for over 10 minutes — film renders and screen sweeps up to
// 2 h. A holder therefore publishes who it is for its slot's life.

/** The longest holder description a marker carries (`withE2eGrant` cuts it). */
export const E2E_HOLDER_MAX_CHARS = 300;

/**
 * A live `e2e` slot holder's marker (`locks/e2e-holders/<pid>-<n>.json`),
 * written by `withE2eGrant` once its slot is held and flocked for the slot's
 * life — the lock is the liveness.
 */
export const E2eHolderMarkerSchema = z.object({
  v: z.literal(1),
  pid: z.number().int().positive(),
  /**
   * What holds the slot, in words: `e2e plugins/…/e2e/x.ts (att-…)` or
   * `browser call of conv-…`.
   */
  holder: z.string().min(1).max(E2E_HOLDER_MAX_CHARS),
  /** When the slot was taken (epoch ms). */
  since: z.number(),
});
export type E2eHolderMarker = z.infer<typeof E2eHolderMarkerSchema>;

const ago = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 90) return `${s} s`;
  const m = Math.round(s / 60);
  return m < 90 ? `${m} min` : `${(m / 60).toFixed(1)} h`;
};

/**
 * The `e2e` slots as a waiter is shown them: `e2e slots 4 of 4 held (1 kept
 * for agent-browser calls): e2e film/e2e/render.ts (att-…) for 41 min, …` —
 * longest-held first, so the holder a wait is really behind leads. A held slot
 * no marker names (a holder of an older CLI, or one between its flock and its
 * marker) is counted.
 */
export function describeE2eHolders(
  holders: readonly E2eHolderMarker[],
  pool: { size: number; backgroundLimit: number },
  nowMs: number,
): string {
  const { size } = pool;
  const kept = size - pool.backgroundLimit;
  const keptNote = kept > 0 ? ` (${kept} kept for agent-browser calls)` : "";
  const named = [...holders]
    .sort((a, b) => a.since - b.since)
    .map((h) => `${h.holder} for ${ago(nowMs - h.since)}`);
  if (named.length === 0)
    return `e2e slots (${size}${keptNote}): no holder recorded — a holder of an older CLI, or one just taking its slot`;
  return `e2e slots ${Math.min(named.length, size)} of ${size} held${keptNote}: ${named.join(", ")}`;
}
