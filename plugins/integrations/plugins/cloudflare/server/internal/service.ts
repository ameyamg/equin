import { defineExternalService } from "@plugins/integrations/plugins/billing/server";

/**
 * Cloudflare's v4 API, called by this plugin's client with the token of
 * Settings → Accounts (auth/cloudflare, whose central key check reaches the
 * same host).
 */
export const cloudflareService = defineExternalService({
  id: "cloudflare",
  provider: "cloudflare",
  account: "account",
  hosts: ["api.cloudflare.com"],
  consoleUrl: "https://dash.cloudflare.com/?to=/:account/billing",
  billing: {
    free: "Cloudflare's API is free on every plan: equin reads zones and Email Routing and edits Cache Rules and purges by tag, none of which is billed per call (only rate-limited, 1,200 calls per 5 minutes).",
  },
});

/**
 * Cloudflare's public DNS-over-HTTPS resolver (1.1.1.1's JSON API), read by
 * the code that asks DNS from `server/` or `machine/` (the site mail check's
 * MX and SPF, Mail's BIMI lookups). Public answers about public names; no
 * account.
 */
export const cloudflareDnsService = defineExternalService({
  id: "cloudflare-dns",
  provider: "cloudflare",
  account: "public",
  hosts: ["cloudflare-dns.com"],
  consoleUrl:
    "https://developers.cloudflare.com/1.1.1.1/encryption/dns-over-https/",
  billing: {
    free: "Cloudflare's public resolver takes no account and costs nothing.",
  },
});
