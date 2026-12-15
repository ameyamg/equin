import {
  defineExternalService,
  ServiceUnreachable,
} from "@plugins/integrations/plugins/billing/server";
import { awakeTimeoutSignal } from "@plugins/packages/plugins/deadline/core";
import type { ProbeResult } from "./monitor";

/**
 * Failures past the dial that still mean no 204 got through: the path reset
 * or dropped the connection (a portal or middlebox on port 80, a link that
 * died mid-request). The probe dials a fresh connection (`connection: close`),
 * so a reset is never a pooled socket the last network left dead.
 */
const NO_ANSWER_CODES: ReadonlySet<string> = new Set([
  "ECONNRESET",
  "EPIPE",
  "ETIMEDOUT",
]);

/**
 * Google's connectivity check: an empty 204 from anywhere with the internet.
 * Plain http on purpose — a captive portal answers it with its own page,
 * which is how a probe tells "behind a portal" from "online".
 */
export const PROBE_URL = "http://connectivitycheck.gstatic.com/generate_204";

/**
 * A third party's answer time: the bound is the network peer's, not our
 * code's. Awake time, so a probe a sleep interrupted is not called offline
 * on wake.
 */
export const PROBE_DEADLINE_MS = 10_000;

export const connectivityCheck = defineExternalService({
  id: "connectivity-check",
  provider: "google",
  account: "public",
  hosts: ["connectivitycheck.gstatic.com"],
  consoleUrl: "https://www.gstatic.com/",
  cost: {
    free: "A public, anonymous endpoint every Android phone and Chrome uses to check it is online: no account, no key, no bill.",
  },
  limits: {
    none: "One empty request when a call fails to reach its host or the network changes, and every 30 s while offline: far below anything Google limits.",
  },
});

/**
 * One probe: online on the 204; offline when the call never reached the
 * host, was reset or dropped on the way (`NO_ANSWER_CODES`), got no answer
 * within the deadline, or got any other answer (a captive portal's page).
 * Any other failure is a bug and is thrown.
 */
export async function probeInternet(): Promise<ProbeResult> {
  try {
    const response = await connectivityCheck.fetch(
      new Request(PROBE_URL, {
        signal: awakeTimeoutSignal(PROBE_DEADLINE_MS),
        redirect: "manual",
        // Bun ignores a Request's `keepalive: false` (measured, 1.4.5); this
        // header keeps the probe's sockets out of the pool, and nothing else
        // calls this host.
        headers: { connection: "close" },
      }),
    );
    await response.body?.cancel();
    return response.status === 204 ? "online" : "offline";
  } catch (err) {
    if (err instanceof ServiceUnreachable) return "offline";
    if (err instanceof DOMException && err.name === "TimeoutError")
      return "offline";
    const code = (err as { code?: unknown }).code;
    if (typeof code === "string" && NO_ANSWER_CODES.has(code)) return "offline";
    throw err;
  }
}
