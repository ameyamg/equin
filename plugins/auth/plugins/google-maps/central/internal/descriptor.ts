import {
  defineAuthProvider,
  type AuthIdentity,
  type AuthProviderDescriptor,
} from "@plugins/auth/core";
import { skuFor } from "@plugins/integrations/plugins/google-maps/plugins/places-api/core";
import { GOOGLE_MAPS_PROVIDER_ID } from "../../core";

/**
 * The key probe: a Text Search asking for place ids only — Google's IDs-only
 * SKU, billed at no cost and uncapped (the Places service's `text-search-ids`
 * free call). It exercises the same host, the same key header and the same
 * per-project enablement + billing checks a real lookup does, and costs
 * nothing, so it needs no meter.
 *
 * It is sent with central's own `fetch`, not the Places service's client:
 * central runs no backend — no billing catalogue, no `billing_counts` — and a
 * key is checked before any backend may hold it. No flaw: a free call has
 * nothing to count; its SKU is derived from its mask by the same `skuFor` the
 * client bills by, and checked below when this module loads, so a field added
 * to the mask that makes the probe billed fails loudly instead of spending
 * uncounted (task-1797265786-8dry9f).
 */
const PROBE_URL = "https://places.googleapis.com/v1/places:searchText";
export const PROBE_FIELD_MASK = "places.id";
const probeSku = skuFor("text-search", PROBE_FIELD_MASK);
if (probeSku !== "text-search-ids")
  throw new Error(
    `[google-maps] the key probe's mask (${PROBE_FIELD_MASK}) is billed as ${probeSku}: it must stay an IDs-only (free) call`,
  );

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
export async function verifyMapsKey(apiKey: string): Promise<AuthIdentity> {
  const res = await fetch(PROBE_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": PROBE_FIELD_MASK,
    },
    body: JSON.stringify({ textQuery: "coffee", pageSize: 1 }),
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
