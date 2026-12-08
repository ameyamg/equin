/**
 * What a run that took a request means for it — pure, so the drainer's
 * decisions are tested without a database.
 */

/** How many runs may take one request before a miss fails it. */
export const MAX_REQUEST_ATTEMPTS = 2;

/** The run a `deploying` request points at, as far as its outcome goes. */
export type TakenRun =
  | { status: "running" }
  | { status: "missing" }
  | { status: "succeeded"; commitSha: string | null; holdsNeed: boolean }
  | { status: "failed" | "needs-approval"; message: string | null };

export type Settlement =
  | { kind: "keep" }
  | { kind: "live"; message: string }
  | { kind: "repend" }
  | { kind: "end"; status: "failed" | "needs-approval"; message: string };

export function settleTaken(
  req: { attempts: number; needSha: string; runId: string },
  run: TakenRun,
): Settlement {
  switch (run.status) {
    case "running":
      return { kind: "keep" };
    case "missing":
      return {
        kind: "end",
        status: "failed",
        message: `the deploy run ${req.runId} that took this request no longer exists`,
      };
    case "failed":
      return {
        kind: "end",
        status: "failed",
        message: run.message ?? `deploy run ${req.runId} failed`,
      };
    case "needs-approval":
      return {
        kind: "end",
        status: "needs-approval",
        message:
          run.message ??
          `deploy run ${req.runId} waits on an approval in the Deploy app`,
      };
    case "succeeded": {
      if (run.holdsNeed) {
        return {
          kind: "live",
          message: `shipped ${short(run.commitSha)} by ${req.runId}`,
        };
      }
      if (req.attempts < MAX_REQUEST_ATTEMPTS) return { kind: "repend" };
      return {
        kind: "end",
        status: "failed",
        message: `${req.runId} shipped ${short(run.commitSha)}, which does not hold ${short(req.needSha)} — after ${req.attempts} runs; the bundle main builds does not contain main's own commit`,
      };
    }
  }
}

function short(sha: string | null): string {
  return sha === null ? "an unrecorded commit" : sha.slice(0, 10);
}
