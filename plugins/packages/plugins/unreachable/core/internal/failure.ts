import { z } from "zod";
import { UNREACHABLE_CODES, type UnreachableError } from "./unreachable";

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
