import {
  defineAuthProvider,
  type AuthIdentity,
  type AuthProviderDescriptor,
} from "@plugins/auth/core";
import { GOOGLE_MAPS_PROVIDER_ID } from "../../core";

/**
 * Cheapest call in the Places API surface, used purely as a liveness probe:
 * it exercises the same host, the same key header and the same per-project
 * enablement + billing checks a real lookup does.
 */
const AUTOCOMPLETE_URL = "https://places.googleapis.com/v1/places:autocomplete";

/**
 * Google returns `{"error":{"code":…,"message":…,"status":…}}` for a rejected
 * key. Surface its own wording — "API not enabled", "billing not enabled",
 * REQUEST_DENIED — verbatim, because that text is the whole diagnosis. A body
 * that is not JSON is passed through as-is rather than discarded.
 */
function googleErrorText(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as {
      error?: { message?: string; status?: string };
    };
    const message = parsed.error?.message;
    const status = parsed.error?.status;
    if (message) return status ? `${status}: ${message}` : message;
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
  }
  return raw.slice(0, 500);
}

/**
 * The wizard's Test step: the key is stored only once a real Places call
 * answers with it, so "Connected" means the key works — whatever its shape.
 */
async function verifyMapsKey(apiKey: string): Promise<AuthIdentity> {
  const res = await fetch(AUTOCOMPLETE_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
    },
    body: JSON.stringify({ input: "coffee" }),
  }).catch((err: unknown) => {
    // Distinguish "this machine could not reach Google" from "Google said no":
    // both arrive in the wizard as a 400, and only one of them is about the key.
    throw new Error(
      `Could not reach Google to verify the key — check this machine's internet connection. (${
        err instanceof Error ? err.message : String(err)
      })`,
    );
  });
  if (!res.ok) {
    throw new Error(
      `Google rejected this key (HTTP ${res.status}). ${googleErrorText(
        await res.text(),
      )}`,
    );
  }
  return { accountId: "primary", displayName: "Google Maps Platform" };
}

export const googleMapsDescriptor: AuthProviderDescriptor = defineAuthProvider({
  id: GOOGLE_MAPS_PROVIDER_ID,
  name: "Google Maps Platform",
  externalService: "google-maps-places",
  kind: "apikey",
  checkoutAccess: {
    kind: "cannot-write",
    why: "a Maps Platform API key reads public place data and reaches none of the user's own (its calls are billed to the user's Cloud project)",
  },
  apiKey: {
    help: "Create an API key in Google Cloud Console → APIs & Services → Credentials, with the Places API enabled and billing linked.",
    verify: verifyMapsKey,
  },
});
