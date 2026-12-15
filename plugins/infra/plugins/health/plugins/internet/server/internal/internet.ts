import { z } from "zod";
import { defineJob } from "@plugins/infra/plugins/jobs/server";
import {
  watchServiceCalls,
  type ServiceCallOutcome,
} from "@plugins/integrations/plugins/billing/server";
import type { UnreachableError } from "@plugins/packages/plugins/unreachable/core";
import { unreachableFailure, type UnreachableFailure } from "../../core";
import { runTracked } from "@plugins/infra/plugins/runtime-profiler/core";
import { createInternetMonitor } from "./monitor";
import { connectivityCheck, probeInternet } from "./probe";
import { publishOutages } from "./served";

/**
 * How long after a probe found the internet down it is asked again. No
 * local signal tells an outage upstream of the machine (the ISP) ended, so
 * this is the one scheduled part — and it runs only while an outage is open.
 */
export const REPROBE_AFTER_MS = 30_000;

/**
 * Re-probes the internet while it is down. Enqueued by each probe that finds
 * it down, `REPROBE_AFTER_MS` later; a probe that gets through enqueues none,
 * so it never runs while online.
 */
export const internetReprobeJob = defineJob({
  name: "internet.reprobe",
  description:
    "While the machine is offline, checks again every 30 seconds whether the internet is back, so the health report's Offline mark ends even when nothing on the machine changed (an outage at the internet provider).",
  // A network call bounded by the probe's 10 s deadline: past instant's ceiling.
  hold: "seconds",
  input: z.object({}),
  event: z.never(),
  dedup: "singleton",
  run: () => monitor.reprobe(),
});

const monitor = createInternetMonitor({
  probe: probeInternet,
  now: Date.now,
  changed: publishOutages,
  scheduleReprobe: () => {
    void internetReprobeJob.enqueue(
      {},
      { runAt: new Date(Date.now() + REPROBE_AFTER_MS) },
    );
  },
});

/**
 * A call that never reached its host, from a caller outside every service
 * client (a websocket, a git fetch): asks the confirming probe that tells
 * whether the internet is down, and answers the facts to keep — the one
 * call such a row makes, so a kept failure is never one no probe looked at.
 * Call it when the call fails, never later with an old error. Calls
 * through a client are noted by the client itself; keep those with core's
 * `unreachableFailure(err)`.
 */
export function noteUnreachable(err: UnreachableError): UnreachableFailure {
  inBackground("unreachable", () => monitor.noteUnreachable(err.at));
  return unreachableFailure(err);
}

/**
 * Start a probe question nobody waits on, in its own span. A probe that
 * throws (a bug) rejects it: an unhandled rejection the reports plugin files.
 */
function inBackground(what: string, work: () => Promise<void>): void {
  void runTracked(`internet:${what}`, work);
}

/** The OS said the network changed (an interface up or down, a route): probe. */
export function noteNetworkChange(): void {
  inBackground("network-change", () => monitor.noteNetworkChange());
}

function onServiceCall(outcome: ServiceCallOutcome): void {
  if (outcome.kind === "unreachable") {
    if (outcome.error.service === connectivityCheck.id) return;
    const { at } = outcome.error;
    inBackground("unreachable", () => monitor.noteUnreachable(at));
    return;
  }
  // The probe's own answer settles itself; counting it as a signal would
  // ask the next probe.
  if (outcome.service === connectivityCheck.id) return;
  inBackground("reached", () => monitor.noteReached());
}

let unwatch: (() => void) | null = null;

export function startInternetWatch(): void {
  unwatch ??= watchServiceCalls(onServiceCall);
}

export function stopInternetWatch(): void {
  unwatch?.();
  unwatch = null;
}
