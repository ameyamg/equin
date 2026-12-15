import { UnreachableError } from "@plugins/packages/plugins/unreachable/core";

/**
 * A fetch through runwareService that failed on the network: Runware never
 * reached (the client's UnreachableError), or the connection failed once
 * reached (fetch's own TypeError, a reset mid-answer).
 */
export function isNetworkFailure(err: unknown): boolean {
  return err instanceof UnreachableError || err instanceof TypeError;
}
