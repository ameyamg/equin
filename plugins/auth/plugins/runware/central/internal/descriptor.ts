import {
  defineAuthProvider,
  type AuthIdentity,
  type AuthProviderDescriptor,
} from "@plugins/auth/core";
import { awakeTimeoutSignal } from "@plugins/packages/plugins/deadline/core";
import { RUNWARE_API_URL, RUNWARE_PROVIDER_ID } from "../../core";
import { keyCheckTask, readKeyCheck } from "./key-check";

/** Runware is a third-party API: the check waits this long, then says so. */
const KEY_CHECK_BUDGET_MS = 20_000;

/**
 * Accept the key only once Runware says it knows it. Without this,
 * `setApiKey` stores any string as Connected.
 */
async function verifyRunwareKey(apiKey: string): Promise<AuthIdentity> {
  try {
    const res = await fetch(RUNWARE_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(keyCheckTask(crypto.randomUUID())),
      signal: awakeTimeoutSignal(KEY_CHECK_BUDGET_MS),
    });
    return readKeyCheck(res.status, await res.text());
  } catch (err) {
    if (err instanceof DOMException && err.name === "TimeoutError") {
      throw new Error(
        `Runware did not answer the key check within ${KEY_CHECK_BUDGET_MS / 1000} s — try again in a moment.`,
      );
    }
    if (err instanceof TypeError) {
      throw new Error(
        `Could not reach Runware to verify the key — check this machine's internet connection. (${err.message})`,
      );
    }
    throw err;
  }
}

export const runwareDescriptor: AuthProviderDescriptor = defineAuthProvider({
  id: RUNWARE_PROVIDER_ID,
  name: "Runware",
  externalService: "runware",
  kind: "apikey",
  checkoutAccess: {
    kind: "cannot-write",
    why: "a Runware key generates images, paid from the Runware balance, and reads only that Runware workspace's own account (its team, keys list, balance and usage); it changes nothing else of the user's, so a worktree build can test generation with it",
  },
  apiKey: {
    help: "Create a key in Runware's dashboard → API Keys, and add funds to its balance.",
    verify: verifyRunwareKey,
  },
});
