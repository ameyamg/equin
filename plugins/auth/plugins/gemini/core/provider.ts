/**
 * The provider id, named once. The central descriptor, the Accounts row and
 * the image provider's key read all take it from here, so they cannot drift
 * onto different spellings of the same account.
 */
export const GEMINI_PROVIDER_ID = "gemini";

/** Where a Gemini API key is made (Google AI Studio → API Keys). */
export const GEMINI_API_KEYS_URL = "https://aistudio.google.com/api-keys";

/**
 * Where a Google AI Pro / Ultra subscriber claims the plan's monthly Cloud
 * credit and sets up the Prepay billing account it lands on (AI Studio →
 * Claim monthly credits / Billing).
 */
export const GEMINI_BILLING_URL = "https://aistudio.google.com/billing";

/** AI Studio's Projects page: its Billing Tier column's Set up billing. */
export const GEMINI_PROJECTS_URL = "https://aistudio.google.com/projects";

/** Google's own page on the plan credit: what it covers and how it is claimed. */
export const GEMINI_PLAN_CREDITS_DOC_URL =
  "https://aistudio.google.com/docs/google-ai-plans";

/** The Gemini API's model list: free to call, so the key check costs nothing. */
export const GEMINI_MODELS_URL =
  "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1";
