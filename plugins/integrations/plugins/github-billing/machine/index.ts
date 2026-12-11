import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import {
  BillingReader,
  ExternalService,
} from "@plugins/integrations/plugins/billing/server";
import {
  githubComputeReader,
  githubService,
  githubSpendReader,
  githubStorageReader,
} from "./internal/billing";

export default {
  description:
    "What GitHub bills the personal account `gh` is signed in as (service github, transport subprocess), as live billing meters read every 6 h through `gh api` — GET /user (login, plan) and GET /users/{login}/settings/billing/usage for this UTC month: actions-compute (Actions compute at list price, in cents, against the plan's included amount — $12 Free, $18 Pro), storage (Actions artifacts and Packages storage averaged over the month so far, in MB, against 500 MB Free / 1 GB Pro; the Actions cache left out) and spend (every usage item's net amount, USD). gh missing or signed out → no-credential (install and sign in); gh's token without the user scope (GitHub answers 404) → no-credential (gh auth refresh -s user); another plan → unparseable, naming it.",
  contributions: [
    ExternalService(githubService),
    BillingReader(githubComputeReader),
    BillingReader(githubStorageReader),
    BillingReader(githubSpendReader),
  ],
} satisfies MachinePluginDefinition;
