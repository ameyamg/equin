import type { ImageRequestError } from "../../core";

/** Where a run was when it threw: before the provider call, in it, or after it answered. */
export type RunStage =
  | { at: "references" }
  | { at: "provider" }
  | { at: "stored"; reportedCostUsd: number | null };

/** A request's reference vanished between the request and its run (deleted meanwhile). */
export class ReferenceGoneError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReferenceGoneError";
  }
}

/**
 * How a run that threw settles: the error recorded, the cost recorded
 * (`null`: unknown — the month's spend counts the estimate; 0: never
 * charged), and whether the throw is a bug (rethrown, so it is reported) or
 * an ordinary end (answered as a failed request).
 *
 * - Before the provider call nothing was charged. A deleted reference is the
 *   user's race, not a bug.
 * - In the provider call, an abort is the run's own bound (`timeout`) or the
 *   server stopping (`signal`) — neither a bug — and the provider may have
 *   charged, so the cost is unknown. Any other throw breaks the provider
 *   contract (a provider answers failures as values).
 * - After the provider answered, the images were paid for: the provider's
 *   reported cost, else unknown.
 */
export function runFailure(input: {
  err: unknown;
  stage: RunStage;
  signal: AbortSignal;
  timeout: AbortSignal;
  timeoutMs: number;
}): { error: ImageRequestError; costUsd: number | null; bug: boolean } {
  const { err, stage } = input;
  const message = err instanceof Error ? err.message : String(err);
  switch (stage.at) {
    case "references":
      if (err instanceof ReferenceGoneError) {
        return {
          error: { kind: "invalid-request", message },
          costUsd: 0,
          bug: false,
        };
      }
      return { error: { kind: "internal", message }, costUsd: 0, bug: true };
    case "provider":
      if (input.signal.aborted) {
        return { error: { kind: "interrupted" }, costUsd: null, bug: false };
      }
      if (input.timeout.aborted) {
        return {
          error: {
            kind: "provider-failed",
            message: `the provider did not answer within ${Math.round(input.timeoutMs / 1000)} s`,
            retryable: true,
          },
          costUsd: null,
          bug: false,
        };
      }
      return { error: { kind: "internal", message }, costUsd: null, bug: true };
    case "stored":
      return {
        error: { kind: "internal", message },
        costUsd: stage.reportedCostUsd,
        bug: true,
      };
  }
}
