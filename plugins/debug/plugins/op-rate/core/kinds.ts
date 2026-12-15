import { z } from "zod";

// The two kinds of monitor window an op's call count is judged in, each against
// its own history: `boot` — the first window of a backend process (every tab
// replays its subscriptions, catch-up runs), `steady` — every later one.
export const OP_RATE_REGIMES = ["boot", "steady"] as const;
export type OpRateRegime = (typeof OP_RATE_REGIMES)[number];

// What an op's calls were counted over when judged against its history: one
// window of a regime, or the clock hour so far (a sustained loop on an op whose
// windows are bursty stays under its usual window peak, never its usual hour).
export const OP_RATE_SPANS = [...OP_RATE_REGIMES, "hour"] as const;
export type OpRateSpan = (typeof OP_RATE_SPANS)[number];

// The jsonb payload for an `op-rate` report. One report per distinct hot op
// (`${kind}:${label}`), so a single hammered op gets its own report pointing
// straight at the cause. The payload carries the call-rate snapshot that tripped
// the threshold: which op, how many calls landed in the window, how long the
// window was, and the threshold it exceeded.
//   • `baseline` — judged against the op's own history: what the calls were
//     counted over (`over`: a boot or steady window, or the clock hour so far),
//     and how many calls the op usually makes over such a span (a high quantile
//     of its last 7 days); `threshold` is derived from it.
//   • no `baseline` — judged against the per-kind warm-up threshold, while this
//     backend has less than a day of history (and every report filed before
//     baselines existed).
/** How many of an op's busiest instances an op-rate report names. */
export const OP_RATE_TOP_VARIANTS = 5;

/** How many of an op's busiest clients an op-rate report names one by one. */
export const OP_RATE_TOP_CLIENTS = 5;

const calls = z.number().int();

/**
 * Whose calls an op's window held (the profiler's `Aggregate.byClient`): an
 * automated browser session by its source (`browser`: the browser agent mark,
 * e.g. `e2e:surface-shots`, `mcp-browser:conv-…`), another agent-marked
 * client by its source (`agent`: the harness's Node-side fetch, a CLI, a
 * proposal send; on reports filed before the two were told apart, browsers
 * too), `user` (no agent mark — a person's tab, or a client stamping none: an
 * MCP tool's fetch), `other` (clients past the top
 * {@link OP_RATE_TOP_CLIENTS}), `unknown` (calls run on behalf of no request
 * or socket: a job, a watcher, a push cascade).
 */
export const OpRateClientCallsSchema = z.discriminatedUnion("client", [
  z.object({ client: z.literal("browser"), source: z.string(), calls }),
  z.object({ client: z.literal("agent"), source: z.string(), calls }),
  z.object({ client: z.literal("user"), calls }),
  z.object({ client: z.literal("other"), calls }),
  z.object({ client: z.literal("unknown"), calls }),
]);
export type OpRateClientCalls = z.infer<typeof OpRateClientCallsSchema>;

/** One client's row in words: `automated browser (e2e:surface-shots)`, `user`, … */
export function clientInWords(c: OpRateClientCalls): string {
  switch (c.client) {
    case "browser":
      return `automated browser (${c.source})`;
    case "agent":
      return `agent-marked (${c.source})`;
    case "user":
      return "user or unmarked client";
    case "other":
      return "other clients";
    case "unknown":
      return "no request (job, watcher, push)";
  }
}

/** A window's clients in one line: `automated browser (e2e:x) ×98, user or unmarked client ×8`. */
export function clientsInWords(rows: readonly OpRateClientCalls[]): string {
  return rows.map((c) => `${clientInWords(c)} ×${c.calls}`).join(", ");
}

export const OpRatePayloadSchema = z.object({
  kind: z.string(),
  label: z.string(),
  callsInWindow: z.number().int(),
  windowMs: z.number().int(),
  threshold: z.number().int(),
  baseline: z
    .object({
      over: z.enum(OP_RATE_SPANS),
      usualCalls: z.number().int(),
    })
    .optional(),
  /**
   * The op's busiest instances in the window that tripped (its spans'
   * `variant`: a watcher's folder, a loader's params), busiest first —
   * absent when its spans name none. Calls are raw for the 5-minute window,
   * even on an hour trip.
   */
  topVariants: z
    .array(z.object({ variant: z.string(), calls: z.number().int() }))
    .max(OP_RATE_TOP_VARIANTS)
    .optional(),
  /**
   * Whose the window's calls were, busiest first (see
   * {@link OpRateClientCallsSchema}); raw for the 5-minute window, like
   * `topVariants`. Absent on reports filed before it existed.
   */
  byClient: z
    .array(OpRateClientCallsSchema)
    .max(OP_RATE_TOP_CLIENTS + 2)
    .optional(),
  /**
   * The window's calls from automated browser sessions (`browser` clients:
   * an e2e run's browser, the agent browser), per standard window. Never
   * judged nor learned: `callsInWindow` (and the history `baseline` was read
   * from) counts the op's other calls only — other agent-marked clients (a
   * CLI, a proposal send, the harness's Node-side fetch) included; `byClient`
   * still lists every client, raw.
   * Absent when there were none, and on reports filed before they were left
   * out.
   */
  automatedCalls: z.number().int().optional(),
});
export type OpRatePayload = z.infer<typeof OpRatePayloadSchema>;

// The jsonb payload for an `op-time` report — the aggregate-time (count×cost)
// twin of op-rate. Two report shapes share this schema, discriminated by
// `label`:
//   • per-op    (`label` present) — ONE op burned `msInWindow` ms across
//     `callsInWindow` calls in the window, past its per-kind `budgetMs`. Carries
//     both ms AND calls so the renderer can state the rate×cost decomposition
//     ("N calls × ~M ms avg") and a `traceId` linking the coherent-instant flight
//     window captured at the trip.
//   • rollup    (`label` absent) — the sum of a kind's per-op ms deltas exceeded
//     `budgetMs` (= per-kind budget × rollupFactor), i.e. cost smeared across
//     many labels each under its own per-op budget. `topLabels` carries the
//     top-10 contributing labels with their ms deltas; no single op to point at,
//     so no `traceId`.
//   • gate      (`kind: "wait"`, `label` the layer) — the ms ops waited on one
//     gate in the window, past `waitMsPerWindow`: summed for a queue gate, the
//     union for an `io` layer (wall time its work was outstanding — then
//     `summedMsInWindow` carries the sum, for context); `callsInWindow` counts
//     the waits, `holders` names who held the gate when it tripped.
// `msInWindow` is OWN time for an op (its waits excluded — they are the
// gate's); `wallMsInWindow` is its wall time, for context;
// `unattributedMsInWindow` the time the recorder's run-time cap took off its
// own time — its thread provably did not run it (an await nobody named), so
// `msInWindow` is then an upper bound.
export const OpTimePayloadSchema = z.object({
  kind: z.string(),
  label: z.string().optional(),
  msInWindow: z.number(),
  wallMsInWindow: z.number().optional(),
  unattributedMsInWindow: z.number().optional(),
  summedMsInWindow: z.number().optional(),
  holders: z.array(z.string()).max(10).optional(),
  callsInWindow: z.number().int(),
  windowMs: z.number().int(),
  budgetMs: z.number(),
  topLabels: z
    .array(z.object({ label: z.string(), deltaMs: z.number() }))
    .optional(),
  traceId: z.string().optional(),
});
export type OpTimePayload = z.infer<typeof OpTimePayloadSchema>;
