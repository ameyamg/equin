import type { HealthStatus } from "@plugins/shell/plugins/health-report/core";
import type { UnreachableFailure } from "@plugins/packages/plugins/unreachable/core";
import { INTERNET_CAUSE } from "./outages";

type FailingStatus = Extract<HealthStatus, { state: "critical" | "attention" }>;

/**
 * A row's status for a failure that never reached its host: red (or amber —
 * `state`) in the row's own words, caused by the `internet` cause at the
 * failure's time. The report folds it while that time lies inside an
 * outage the internet probe confirmed (grey, uncounted, under "Offline
 * since …"); outside every outage — the internet was up, so the host itself
 * is away — it counts as the row's failure, as it would without the cause.
 *
 * The row never writes `causedBy` itself: the cause and the time come from
 * the failure.
 */
export function unreachableStatus(
  failure: UnreachableFailure,
  words: {
    summary: string;
    title?: string;
    /** Default `critical`. */
    state?: "critical" | "attention";
  },
): FailingStatus {
  const causedBy = { cause: INTERNET_CAUSE, at: failure.at };
  const { summary, title } = words;
  return words.state === "attention"
    ? { state: "attention", summary, title, causedBy }
    : { state: "critical", summary, title, causedBy };
}
