import {
  defineAuthProvider,
  type AuthIdentity,
  type AuthProviderDescriptor,
} from "@plugins/auth/core";
import { awakeTimeoutSignal } from "@plugins/packages/plugins/deadline/core";
import { ANTHROPIC_ADMIN_PROVIDER_ID, ANTHROPIC_API_VERSION } from "../../core";
import { readAdminKeyCheck } from "./key-check";

/** Anthropic is a third-party API: the check waits this long, then says so. */
const KEY_CHECK_BUDGET_MS = 20_000;

/**
 * Accept the key only once the Admin API answers with it. Without this,
 * `setApiKey` stores any string as Connected.
 */
async function verifyAdminKey(apiKey: string): Promise<AuthIdentity> {
  try {
    const res = await fetch("https://api.anthropic.com/v1/organizations/me", {
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": ANTHROPIC_API_VERSION,
      },
      signal: awakeTimeoutSignal(KEY_CHECK_BUDGET_MS),
    });
    return readAdminKeyCheck(res.status, await res.text());
  } catch (err) {
    if (err instanceof DOMException && err.name === "TimeoutError") {
      throw new Error(
        `Anthropic did not answer the key check within ${KEY_CHECK_BUDGET_MS / 1000} s — try again in a moment.`,
      );
    }
    if (err instanceof TypeError) {
      throw new Error(
        `Could not reach Anthropic to verify the key — check this machine's internet connection. (${err.message})`,
      );
    }
    throw err;
  }
}

export const anthropicAdminDescriptor: AuthProviderDescriptor =
  defineAuthProvider({
    id: ANTHROPIC_ADMIN_PROVIDER_ID,
    name: "Anthropic Admin",
    externalService: "anthropic-api",
    kind: "apikey",
    checkoutAccess: {
      kind: "refused",
      why: "an Admin API key manages the Anthropic organization — it creates and revokes API keys, invites and removes members and changes workspaces — and Anthropic has no read-only form of it",
    },
    apiKey: {
      help: "Create an Admin key in the Anthropic Console → Settings → Admin keys (organization admins only).",
      verify: verifyAdminKey,
    },
  });
