import { arrayContains } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { _deployDeployments } from "@plugins/apps/plugins/deploy/plugins/deployments/server";
import { defineExternalService } from "@plugins/integrations/plugins/billing/server";

/**
 * The user's own deployed sites, as reached from the outside (Cloudflare →
 * the box): the public-path probe's only client. Their hosts are the
 * deployments' own domains — data the user typed, unknown to any build — so
 * the client asks, before each call, whether the host is one of them.
 */
export const deployedSites = defineExternalService({
  id: "deployed-sites",
  provider: "self",
  account: "own-sites",
  hosts: {
    runtime:
      "the hostnames of the user's own deployments (deploy_deployments.hostnames)",
    allows: async (host) =>
      (
        await db
          .select({ id: _deployDeployments.id })
          .from(_deployDeployments)
          .where(arrayContains(_deployDeployments.hostnames, [host]))
          .limit(1)
      ).length > 0,
  },
  consoleUrl: "https://dash.cloudflare.com/",
  cost: {
    free: "The user's own sites, on their own box behind Cloudflare's free plan: a request to them is billed by no one.",
  },
  limits: {
    none: "The user's own sites: only Cloudflare's own protections apply, and equin's probe is one request per check.",
  },
});
