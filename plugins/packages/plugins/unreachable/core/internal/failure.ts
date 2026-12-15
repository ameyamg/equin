import { z } from "zod";
import { UNREACHABLE_CODES, UnreachableError } from "./unreachable";

/**
 * A call that never reached its host, as a caller keeps it (in a table, a
 * live value, memory): JSON-safe, the error's own facts. Made from the error
 * by {@link unreachableFailure}; a health row turns it into its status with
 * infra/health/internet's `unreachableStatus`.
 */
export const UnreachableFailureSchema = z.object({
  kind: z.literal("unreachable"),
  host: z.string(),
  code: z.enum(UNREACHABLE_CODES),
  /** Epoch ms: when the call failed — the error's own time. */
  at: z.number(),
});
export type UnreachableFailure = z.infer<typeof UnreachableFailureSchema>;

/** The facts of an `UnreachableError` (a billing client's `ServiceUnreachable` included), to keep. */
export function unreachableFailure(err: UnreachableError): UnreachableFailure {
  return { kind: "unreachable", host: err.host, code: err.code, at: err.at };
}

/**
 * The facts of the first `UnreachableError` in `err`'s cause chain (itself
 * included), or null when the chain holds none — for a caller that keeps a
 * failure some layer wrapped (a provider's own error over its client's
 * `ServiceUnreachable`). Classified already, and told to the internet
 * monitor by whoever classified it (a service client, `noteUnreachable`).
 */
export function unreachableFailureIn(err: unknown): UnreachableFailure | null {
  const seen = new Set<unknown>();
  let e: unknown = err;
  while (e instanceof Error && !seen.has(e)) {
    if (e instanceof UnreachableError) return unreachableFailure(e);
    seen.add(e);
    e = e.cause;
  }
  return null;
}
