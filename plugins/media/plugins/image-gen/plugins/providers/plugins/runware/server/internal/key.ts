import {
  AuthCentralOfflineError,
  getTokenFromCentral,
} from "@plugins/auth/server";
import { RUNWARE_PROVIDER_ID } from "@plugins/auth/plugins/runware/core";
import type { RunwareKey } from "./generate";

/**
 * The Runware key read through `getToken` (central's token read). Worktree
 * builds get it too (the account's `checkoutAccess` is `cannot-write`).
 * Central offline (`AuthCentralOfflineError`, or a token failure it answers)
 * is `unavailable`: a new generation throws on it (a deployment fault), a
 * collect asks again later (the task is running and billed; central may be
 * back by the next check). Any other throw is a bug and propagates.
 */
export function runwareKeyFrom(
  getToken: typeof getTokenFromCentral,
): RunwareKey {
  return async () => {
    let res: Awaited<ReturnType<typeof getTokenFromCentral>>;
    try {
      res = await getToken({ providerId: RUNWARE_PROVIDER_ID });
    } catch (err) {
      if (err instanceof AuthCentralOfflineError) {
        return { kind: "unavailable", message: err.message };
      }
      throw err;
    }
    if (res.ok) return { kind: "key", key: res.accessToken };
    if (res.needsConsent) return { kind: "none" };
    return { kind: "unavailable", message: res.message };
  };
}

/** The stored key from central. */
export const centralRunwareKey: RunwareKey =
  runwareKeyFrom(getTokenFromCentral);
