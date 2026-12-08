/**
 * The provider id, named once. The central descriptor, the Accounts row and
 * the image provider's key read all take it from here.
 */
export const RUNWARE_PROVIDER_ID = "runware";

/**
 * Runware's dashboard: its API Keys page makes a key, its billing settings add
 * funds (from $20) — every generation is paid from that balance. Its own pages
 * are client-routed, so only the root is linked.
 */
export const RUNWARE_DASHBOARD_URL = "https://my.runware.ai/";

/**
 * Runware's one REST endpoint: a POST of a JSON array of tasks, the key as
 * `Authorization: Bearer <key>` (https://runware.ai/docs/getting-started/how-to-connect).
 */
export const RUNWARE_API_URL = "https://api.runware.ai/v1";
