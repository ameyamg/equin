import { z } from "zod";
import { FINDING_SOURCES } from "@plugins/debug/plugins/slow-ops/core";

/** How many ops a day's ranking of work files, the largest first. */
export const RESTART_COST_TOP_N = 10;
/**
 * A restart whose slowest visible tab waited this long to be live again
 * (drop → every replayed read answered) is a slow one: the day files its
 * recovery report when it had one. Half slow-ops' per-tab `live-again` alert
 * (10 s): a wait a person notices, paid on every restart like it, under the
 * bar a single tab's alert files at.
 */
export const RESTART_RECOVERY_SLOW_MS = 5_000;
/** How many of the day's slowest restarts the recovery report lists, with their evidence. */
export const RESTART_RECOVERY_LISTED = 5;
/** Queue gates and work ops listed per restart, and gates listed for the day. */
export const RESTART_RECOVERY_EVIDENCE = 3;
export const RESTART_RECOVERY_DAY_GATES = 5;
/**
 * An op held for less than this over a whole day files nothing: a few
 * seconds a day is not worth a person's look, whatever its rank.
 */
export const RESTART_COST_MIN_DAY_MS = 10_000;

/** What an op's held own time was made of, summed over its findings that carried a split. */
export const RestartCostSplitSchema = z.object({
  /** The own time the split covers (findings without one — a tab's item, a count — are outside it). */
  coveredMs: z.number(),
  cpuMs: z.number(),
  stalledMs: z.number(),
  dbMs: z.number(),
  ioMs: z.number(),
  otherAwaitedMs: z.number(),
});
export type RestartCostSplit = z.infer<typeof RestartCostSplitSchema>;

/** One op of a day's ranking, as the report on another op lists it. */
export const RestartCostEntrySchema = z.object({
  rank: z.number(),
  source: z.enum(FINDING_SOURCES),
  op: z.string(),
  totalMs: z.number(),
  restarts: z.number(),
});
export type RestartCostEntry = z.infer<typeof RestartCostEntrySchema>;

/** One gate's queue in a restart: evidence of where a slow restart's time went, never a headline. */
export const RestartGateSchema = z.object({
  op: z.string(),
  /** The longest one reader waited: bounded by the wall clock, unlike the sum. */
  maxMs: z.number(),
  /** Readers' waits summed (in parallel: can exceed the wall clock). */
  totalMs: z.number(),
  count: z.number(),
});

/** One of the day's slowest restarts, as its tabs saw it, and what it held. */
export const SlowRestartSchema = z.object({
  /** ISO instant its backend became ready. */
  readyAt: z.string(),
  commit: z.string().nullable(),
  /** Its slowest visible tab's wait: drop → every replayed read answered (awake ms). */
  tabMs: z.number(),
  /** Visible tabs that recovered onto it. */
  tabs: z.number(),
  /** The slowest tab's wait is a lower bound (cut at the 60 s cap, or a read given up on). */
  censored: z.boolean(),
  /** The host's worst 1-minute load average around its ready (its minute and the next); null unsampled. */
  load1: z.number().nullable(),
  gates: z.array(RestartGateSchema).max(RESTART_RECOVERY_EVIDENCE),
  /** Its largest held work, by own time. */
  work: z
    .array(
      z.object({
        source: z.enum(FINDING_SOURCES),
        op: z.string(),
        totalMs: z.number(),
      }),
    )
    .max(RESTART_RECOVERY_EVIDENCE),
});
export type SlowRestart = z.infer<typeof SlowRestartSchema>;

/**
 * The day's `recovery` report: the restarts judged by what their tabs waited
 * to be live again (latency-ledger's per-tab recoveries, attributed to the
 * restart they recovered onto), filed when one was slow
 * ({@link RESTART_RECOVERY_SLOW_MS}). Queue gates are its evidence — what the
 * slow restarts' readers waited on — never ranked by their summed waits,
 * which grow with the herd's size times the drain and so amplify host load
 * far past what any tab waited (report-1796775600-ast4zo: 47× the day before
 * for a 2–3× slower drain).
 */
export const RestartRecoveryPayloadSchema = z.object({
  measure: z.literal("recovery"),
  day: z.string(),
  /** The day's restarts whose tabs replayed. */
  dayRestarts: z.number(),
  /** Restarts at least one visible tab recovered onto: the ones the percentiles are over. */
  measuredRestarts: z.number(),
  /** Visible tabs' recoveries counted, and how many of them are lower bounds. */
  tabs: z.number(),
  censoredTabs: z.number(),
  /** Every counted tab's wait, summed (ms): the person-time the day's restarts cost. */
  totalTabMs: z.number(),
  /** Per restart (its slowest tab): median, 95th percentile, worst. */
  p50Ms: z.number(),
  p95Ms: z.number(),
  maxMs: z.number(),
  slowBarMs: z.number(),
  /** Restarts whose slowest tab waited the bar or more. */
  slowRestarts: z.number(),
  slowest: z.array(SlowRestartSchema).max(RESTART_RECOVERY_LISTED),
  /** The day's queue gates: in how many restarts (and slow ones) readers waited on each, and the longest wait. */
  gates: z
    .array(
      z.object({
        op: z.string(),
        restarts: z.number(),
        slowRestarts: z.number(),
        maxMs: z.number(),
        totalMs: z.number(),
      }),
    )
    .max(RESTART_RECOVERY_DAY_GATES),
});
export type RestartRecoveryPayload = z.infer<
  typeof RestartRecoveryPayloadSchema
>;

/**
 * The `restart-cost` report: one op's work held as evidence across one UTC
 * day's restarts of this backend (D29). One report per op (fingerprint
 * `restart-cost:<source>:<op>`), so its fix is judged on its own; a day's
 * ranking files as one incident (one bell), each report listing the others.
 */
export const RestartCostOpPayloadSchema = z.object({
  /** The UTC day, `YYYY-MM-DD`: restarts whose backend became ready in it. */
  day: z.string(),
  source: z.enum(FINDING_SOURCES),
  /** The op, as its monitor names it (`loader prototypes.list`, `wait read-admit`, an op-rate `<kind> <label>`, a boot hook's span). */
  op: z.string(),
  /**
   * Which ranking it is in: `work` (own time the op spent). `queued` (a gate's
   * readers' waits summed) is only on reports filed before the recovery
   * report replaced that ranking — a gate is now its evidence.
   */
  measure: z.enum(["work", "queued"]),
  /** Its place in its ranking, 1 the largest. */
  rank: z.number(),
  /** Own time held, summed over the day (ms). */
  totalMs: z.number(),
  /** Findings held. */
  count: z.number(),
  /** Restarts it was held in. */
  restarts: z.number(),
  /** The day's restarts whose tabs replayed (any held finding is in one of them). */
  dayRestarts: z.number(),
  /** totalMs ÷ restarts: what one restart it ran in paid. */
  perRestartMs: z.number(),
  /** The largest one finding (ms). */
  maxMs: z.number(),
  /** An op-rate burst: calls counted, summed. */
  calls: z.number().optional(),
  split: RestartCostSplitSchema.optional(),
  /** The newest finding's own message, as its report would have said it. */
  sample: z.string(),
  /** Every op of its ranking held that day, summed (ms), and how many distinct ops. */
  dayTotalMs: z.number(),
  dayOps: z.number(),
  /** The rest of the same ranking that day. */
  others: z.array(RestartCostEntrySchema).max(RESTART_COST_TOP_N),
});
export type RestartCostOpPayload = z.infer<typeof RestartCostOpPayloadSchema>;

/** A `restart-cost` report: one op's work, or the day's recovery. */
export const RestartCostPayloadSchema = z.union([
  RestartCostOpPayloadSchema,
  RestartRecoveryPayloadSchema,
]);
export type RestartCostPayload = z.infer<typeof RestartCostPayloadSchema>;
