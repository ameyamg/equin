import { z } from "zod";
import { SLOT_HOLDER_KINDS } from "@plugins/infra/plugins/git/plugins/main-slots/plugins/boot-lease/core";

const HolderSchema = z.object({
  pid: z.number().int(),
  kind: z.enum(SLOT_HOLDER_KINDS),
  mode: z.enum(["shared", "exclusive"]),
  acquiredAt: z.string(),
  label: z.string().nullable(),
});

/**
 * The report kind a build files when it found no free slot and as many
 * slots draining as the leak limit allows: it waits for the oldest draining
 * one instead of making another — draining slots piling up mean processes
 * outlive their apps' switches (a leak, not a busy pool).
 */
export const SLOTS_EXHAUSTED_REPORT_KIND = "main-slots-exhausted";

/** Its payload: every draining slot with its live holders as found. */
export const SlotsExhaustedPayloadSchema = z.object({
  /** The leak limit: the most draining slots a build makes room beside. */
  limit: z.number().int().positive(),
  /** The slot the build then waited on (the oldest draining one). */
  waitedOn: z.string(),
  /**
   * How long the build had been waiting when this was filed: 0 when it
   * started to, then again every ~10 min while it still waits
   * (`EXHAUSTED_REFILE_MS`) — a stalled main deploy stays visible.
   */
  waitingMs: z.number().nonnegative(),
  slots: z.array(
    z.object({
      slot: z.string(),
      /** When it stopped serving (`null`: not stamped yet). */
      unservedAt: z.string().nullable(),
      holders: z.array(HolderSchema),
    }),
  ),
});
export type SlotsExhaustedPayload = z.infer<typeof SlotsExhaustedPayloadSchema>;

/**
 * The report kind filed per holder that kept a slot past its switch by more
 * than the drain threshold (`main-slots` config `drainReportAfterSec`) —
 * captured at release (a drain record), or found still holding at reclaim.
 * Fingerprinted by (kind, label): one row per job, its occurrences counted.
 */
export const DRAIN_SLOW_REPORT_KIND = "main-slot-drain-slow";

/**
 * One request a gateway drain waited on (`gateway/drain_note.go`,
 * `heldRequest`; a field the gateway adds is let through — the gateway and
 * the reclaim reading its note can run different commits): the path names
 * the caller where it can (an MCP call's is `/api/mcp/<conv-…>`).
 */
export const HeldRequestSchema = z.object({
  method: z.string(),
  path: z.string(),
  userAgent: z.string(),
  principal: z.string(),
  remoteAddr: z.string(),
  /** Epoch ms. */
  openedAt: z.number(),
  /** How long it had run when the drain began. */
  openBeforeMs: z.number(),
  /** How long the drain waited on it: to its end, or to the drain's end while `stillOpen` (cut by the stop). */
  heldMs: z.number(),
  stillOpen: z.boolean(),
});
export type HeldRequest = z.infer<typeof HeldRequestSchema>;

/**
 * What one gateway drain of a backend waited on, as the gateway notes it
 * (`drainNote`, pinned by `gateway/testdata/drain-note.json`) — written for
 * a drain of ≥ 1 s.
 */
export const GatewayDrainNoteSchema = z.object({
  pid: z.number().int(),
  worktree: z.string(),
  /**
   * Epoch ms the drain began: a hot restart's swap — or, for a backend
   * adopted from an older gateway generation, once that generation released
   * it (the time its own connections held it before is not in the note).
   */
  startedAt: z.number(),
  waitedMs: z.number(),
  /** The drain ran out (30 s) and the backend was stopped with requests open. */
  timedOut: z.boolean(),
  /** How many requests it waited on; `held` names the longest held (at most 10). */
  requests: z.number().int(),
  held: z.array(HeldRequestSchema),
});
export type GatewayDrainNote = z.infer<typeof GatewayDrainNoteSchema>;

export const DrainSlowPayloadSchema = z.object({
  kind: z.enum(SLOT_HOLDER_KINDS),
  label: z.string().nullable(),
  pid: z.number().int(),
  /** Wall-clock span from the switch to the release (or to reclaim, still holding). */
  heldPastSwitchMs: z.number(),
  /**
   * The machine's sleep inside that span — the threshold is judged on the
   * span less it. `null`: it could not be told (another boot, no sleep clock,
   * a record written before it existed). Absent on reports filed before it.
   */
  sleptMs: z.number().nullable().default(null),
  thresholdMs: z.number(),
  slot: z.string(),
  commit: z.string().nullable(),
  /** `true`: found still holding at reclaim; `false`: released that late. */
  stillHolding: z.boolean(),
  /**
   * `true`: killed while holding, found dead later — `heldPastSwitchMs` is
   * when it was last seen alive (a lower bound). Absent on reports filed
   * before it existed.
   */
  foundDead: z.boolean().default(false),
  /**
   * When the holder took its lease, relative to the switch (wall clock):
   * negative for one already holding then, positive for work STARTED in a
   * slot that already served no app — whose span still counts from the
   * switch, not from its own start. `null`: not recorded (a record written
   * before it was, the guard bootstrap's copy); absent on reports filed
   * before it existed.
   */
  startedAfterSwitchMs: z.number().nullable().default(null),
  /**
   * A backend's: what the gateway's drain of it waited on (its note for this
   * pid). `null`: no note — not a backend, a drain under 1 s, a gateway
   * from before the notes, or still holding with no drain run yet. Absent on
   * reports filed before it existed.
   */
  gatewayDrain: GatewayDrainNoteSchema.nullable().default(null),
});
export type DrainSlowPayload = z.infer<typeof DrainSlowPayloadSchema>;

/** One row per (holder kind, label): the job to make faster, or stop outliving its app. */
export function drainSlowFingerprint(
  d: Pick<DrainSlowPayload, "kind" | "label">,
): string {
  return `${DRAIN_SLOW_REPORT_KIND}:${d.kind}:${d.label ?? "-"}`;
}

/** The one-line message a drain-slow report carries. */
export function drainSlowMessage(d: DrainSlowPayload): string {
  const who = `${d.kind}${d.label === null ? "" : ` ${d.label}`} (pid ${d.pid})`;
  const s = heldSpan(d);
  const tail = startedAfter(d) + drainWaitedOn(d);
  if (d.stillHolding)
    return `${who} still holds main slot ${d.slot} ${s} after its app switched away${tail}`;
  if (d.foundDead)
    return `${who} held main slot ${d.slot} at least ${s} after its app switched away, then was killed while holding it${tail}`;
  return `${who} held main slot ${d.slot} ${s} after its app switched away${tail}`;
}

/**
 * `; the gateway's drain waited on POST /api/mcp/conv-… (17 s)` — the
 * requests a backend's drain was held by, longest first (three at most) —
 * else nothing.
 */
function drainWaitedOn(d: Pick<DrainSlowPayload, "gatewayDrain">): string {
  const g = d.gatewayDrain;
  if (g === null || g.held.length === 0) return "";
  const named = g.held
    .slice(0, 3)
    .map(
      (h) =>
        `${h.method} ${h.path} (${Math.round(h.heldMs / 1000)} s${h.stillOpen && g.timedOut ? ", cut at the drain timeout" : ""})`,
    );
  const more = g.requests - named.length;
  return `; the gateway's drain waited on ${named.join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
}

/**
 * ` (started 33 s after the switch)` for a holder that took the slot once it
 * served no app — its span counts from the switch, not from its own start —
 * else nothing.
 */
function startedAfter(
  d: Pick<DrainSlowPayload, "startedAfterSwitchMs">,
): string {
  if (d.startedAfterSwitchMs === null || d.startedAfterSwitchMs < 1000)
    return "";
  return ` (started ${Math.round(d.startedAfterSwitchMs / 1000)} s after the switch)`;
}

/**
 * The span as judged: its awake seconds, with the wall clock beside them when
 * the machine slept inside it (`412 s awake (7384 s on the wall clock)`).
 */
export function heldSpan(
  d: Pick<DrainSlowPayload, "heldPastSwitchMs" | "sleptMs">,
): string {
  const wall = Math.round(d.heldPastSwitchMs / 1000);
  if (d.sleptMs === null || d.sleptMs < 1000) return `${wall} s`;
  const awake = Math.round((d.heldPastSwitchMs - d.sleptMs) / 1000);
  return `${awake} s awake (${wall} s on the wall clock)`;
}
