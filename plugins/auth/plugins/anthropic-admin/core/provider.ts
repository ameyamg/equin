/**
 * The provider id, named once. The central descriptor, the Accounts row and
 * the cost reader's key read all take it from here.
 */
export const ANTHROPIC_ADMIN_PROVIDER_ID = "anthropic-admin";

/**
 * The Console page where an organization admin makes an Admin API key
 * (Settings → Admin keys). Only members with the admin role can.
 */
export const ANTHROPIC_ADMIN_KEYS_URL =
  "https://console.anthropic.com/settings/admin-keys";

/** The `anthropic-version` header every Admin API call sends. */
export const ANTHROPIC_API_VERSION = "2023-06-01";
