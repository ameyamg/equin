import { getTokenFromCentral } from "@plugins/auth/server";
import { RUNWARE_PROVIDER_ID } from "@plugins/auth/plugins/runware/core";
import type { RunwareKey } from "./generate";

/**
 * The stored key from central. Worktree builds get it too (the account's
 * `checkoutAccess` is `cannot-write`). Any other token failure — central
 * offline, the provider unknown to central — is a deployment fault and throws.
 */
export const centralRunwareKey: RunwareKey = async () => {
  const res = await getTokenFromCentral({ providerId: RUNWARE_PROVIDER_ID });
  if (res.ok) return res.accessToken;
  if (res.needsConsent) return null;
  throw new Error(`Runware key unavailable: ${res.message}`);
};
