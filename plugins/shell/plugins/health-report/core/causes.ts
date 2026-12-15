import type {
  CauseTimeline,
  HealthOutage,
  HealthStatus,
  OwnFailure,
} from "./types";

/** "This is the row's own breakage": the `causedBy` of a failure nothing outside the row explains. */
export const ownFailure: OwnFailure = { cause: null };

/**
 * Why a reported status fails, as the report reads it against the causes:
 *
 * - `own` — counted as it is: not a failure, its own failure, or a cause no
 *   contribution declares (the loud side: a typo'd or missing cause stays red);
 * - `pending` — its cause's outages are not known yet: not known yet itself;
 * - `explained` — `causedBy.at` lies inside one of its cause's outages.
 */
export type Explanation =
  | { kind: "own" }
  | { kind: "pending"; cause: CauseTimeline }
  | { kind: "explained"; cause: CauseTimeline; outage: HealthOutage };

const OWN: Explanation = { kind: "own" };

/** True when `at` lies inside the outage (both ends included; no `to` = ongoing). */
export function outageContains(outage: HealthOutage, at: number): boolean {
  return outage.from <= at && (outage.to === undefined || at <= outage.to);
}

/** Read one status's `causedBy` against the causes (see {@link Explanation}). */
export function explanationOf(
  status: HealthStatus | undefined,
  causes: readonly CauseTimeline[],
): Explanation {
  if (status?.state !== "attention" && status?.state !== "critical") return OWN;
  const causedBy = status.causedBy;
  if (causedBy === undefined || causedBy.cause === null) return OWN;
  const cause = causes.find((c) => c.id === causedBy.cause);
  if (cause === undefined) return OWN;
  if (cause.outages.state === "pending") return { kind: "pending", cause };
  const outage = cause.outages.outages.find((o) =>
    outageContains(o, causedBy.at),
  );
  return outage === undefined ? OWN : { kind: "explained", cause, outage };
}

/** The cause's ongoing outage, if one lasts now. */
export function ongoingOutage(cause: CauseTimeline): HealthOutage | undefined {
  if (cause.outages.state === "pending") return undefined;
  return cause.outages.outages.find((o) => o.to === undefined);
}

/**
 * How the report draws a status, given its explanation: an explained failure
 * grey (`explainedView`), one whose cause is not known yet as not known yet
 * (never red a moment before it turns grey), anything else as it is.
 */
export function viewOf(
  status: HealthStatus,
  explanation: Explanation,
): HealthStatus {
  switch (explanation.kind) {
    case "explained":
      return explainedView(status);
    case "pending":
      return { state: "unknown" };
    case "own":
      return status;
  }
}

/**
 * How the report draws a failure its cause explains: grey (`info`, so no
 * remedy and no tint), in the row's own words — listed under the cause, not
 * where the row sits.
 */
export function explainedView(status: HealthStatus): HealthStatus {
  return {
    state: "info",
    summary: status.summary ?? "",
    ...("title" in status && status.title !== undefined
      ? { title: status.title }
      : {}),
  };
}
