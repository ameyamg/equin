import {
  defineAuthProvider,
  type AuthIdentity,
  type AuthProviderDescriptor,
} from "@plugins/auth/core";
import { readGoogleApiError } from "@plugins/integrations/plugins/google-api/core";
import {
  GEMINI_API_KEYS_URL,
  GEMINI_MODELS_URL,
  GEMINI_PROVIDER_ID,
} from "../../core";

/**
 * Accept the key only once the Gemini API answers its (free) model list with
 * it — without a `verify`, `setApiKey` stores any string as Connected. What
 * this cannot see is billing: a key on a project with no paid balance lists
 * models and is refused at generation (`out-of-credit` / `key-refused`), so the
 * setup steps say to set billing up before pasting.
 */
async function verifyGeminiKey(apiKey: string): Promise<AuthIdentity> {
  const res = await fetch(GEMINI_MODELS_URL, {
    headers: { "x-goog-api-key": apiKey },
  }).catch((err: unknown) => {
    // "this machine could not reach Google" is not a verdict on the key.
    throw new Error(
      `Could not reach Google to verify the key — check this machine's internet connection. (${
        err instanceof Error ? err.message : String(err)
      })`,
    );
  });
  if (!res.ok) {
    const refusal = readGoogleApiError(res.status, await res.text());
    throw new Error(
      `Google rejected this key (HTTP ${res.status}${refusal.reason ? `, ${refusal.reason}` : ""}): ${refusal.message}. Create one at ${GEMINI_API_KEYS_URL}.`,
    );
  }
  return { accountId: "primary", displayName: "Gemini API key" };
}

export const geminiDescriptor: AuthProviderDescriptor = defineAuthProvider({
  id: GEMINI_PROVIDER_ID,
  name: "Gemini API",
  kind: "apikey",
  checkoutAccess: {
    kind: "cannot-write",
    // So an agent's worktree build can generate (part 1 of the image-gen
    // design asks for it). It spends from the key's project, bounded only by
    // its prepaid balance or the spend cap the user sets
    // (aistudio.google.com/spend) — the cost of testing generation outside main.
    why: "a Gemini API key reaches no data the user keeps elsewhere: assuming the key's project is the one made for equin (the setup steps say so), all it stores is the Gemini interactions equin's own image generations made (prompts, references, images; kept up to 55 days), which a worktree may read, add to or delete; it spends from the project, bounded only by its prepaid balance or a spend cap the user sets",
  },
  apiKey: {
    // Every Google API key is `AIza` + 35 URL-safe characters. Catches a
    // truncated or mis-pasted key before any network call.
    pattern: /^AIza[0-9A-Za-z_-]{35}$/,
    help: `Create an API key in Google AI Studio (${GEMINI_API_KEYS_URL}) on a project whose billing is set up — Google AI Pro's monthly credit pays for it once claimed.`,
    verify: verifyGeminiKey,
  },
});
