/**
 * What kind of problem a report kind records — the axis a consumer splits
 * reports on without naming a kind (supervisor event streams route errors and
 * slow ops to different supervisors).
 *
 * - `error`: something went wrong — a crash, a failed request, a broken
 *   invariant.
 * - `slow-op`: something was too slow or too big — a stall, a slow
 *   interaction, a blown budget.
 * - `test`: a test of the app's own code fails on main — the code is
 *   checked, not run by a user: its own stream and owner.
 * - `harness`: the tooling agents work through failed — a tool-call guard
 *   that crashed — not the app's code: its own stream, routed to whoever owns
 *   the harness.
 * - `project`: a registered external project's own command fails (its check
 *   on its main) — the project's problem, not equin's: its kind's plugin
 *   sends it to the project's own background supervisor, never to equin's streams.
 */
export const REPORT_CATEGORIES = [
  "error",
  "slow-op",
  "test",
  "harness",
  "project",
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];
