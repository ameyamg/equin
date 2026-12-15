import { createCancellation } from "@plugins/packages/plugins/cancellation/core";
import { recordReadyInstant } from "./profiler";

// Server readiness flag. Flipped once the `onReadyBlocking` barrier completes
// (migrations applied, DB pool warm, config registry built). `GET
// /api/health/ready` reports this, and the gateway gates its hot-swap on it so
// it never swaps to a backend that is accepting connections but not yet able to
// serve correctly. Background `onReady` work does NOT gate this flag. Marking
// it also stamps the profiler's ready instant (`timeToReadyMs`), the boot
// monitor's trip metric.
let ready = false;

// Boot-settled flag: every boot phase of this process has run — the post-ready
// phases (`onReady`, `onAllReady`) and the settled phase (`onSettled`) after
// them. `GET /api/health` reports it as `boot: "settled"`, and it is what a
// deploy waits for: a backend that passed its ready barrier and then died in a
// post-ready phase (2026-11-08: main exited ~5 s after ready, every boot) never
// reaches it, so "deployed" can mean "booted to the end and still the same
// process" rather than "answered once".
let settled = false;

export function markServerReady(): void {
  ready = true;
  recordReadyInstant();
}

export function isServerReady(): boolean {
  return ready;
}

export function markServerSettled(): void {
  settled = true;
}

/** Where this process's boot stands, as `GET /api/health` reports it. */
export function serverBootState(): "booting" | "ready" | "settled" {
  if (settled) return "settled";
  return ready ? "ready" : "booting";
}

// Retired: the gateway has swapped this backend out (its retire notice,
// `framework/http-router`'s RETIRE_NOTICE_PATH), or is stopping it (its
// SIGTERM, which retires it whether or not a notice came first). No new
// request reaches it; the requests it holds are waited for at most 30 s, then
// it is stopped. Only a serving backend is ever retired — an exec child, a
// browser host or a test never is, and their signal never aborts.
const retired = createCancellation(
  "this backend's requests: the gateway swapped it out",
);

/** Record the gateway's retire notice. Idempotent. */
export function markServerRetired(): void {
  if (!retired.signal.aborted) retired.cancel();
}

/**
 * Aborted once the gateway has swapped this backend out or begun stopping it. A request that waits
 * on work this process does not own to the end (a run that outlives any
 * backend) stops waiting on it and answers what it has, so the old backend's
 * drain — on main, its slot — is not held by it.
 */
export function serverRetiredSignal(): AbortSignal {
  return retired.signal;
}
