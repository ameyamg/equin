import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { ConfigV2 } from "@plugins/config_v2/server";
import { ExternalService } from "@plugins/integrations/plugins/billing/server";
import { notionAuthConfig } from "../shared";
import { notionService } from "./internal/service";

// Worktree-side registration carrier — the OAuth runtime lives in
// `../central/`. It registers the config schema and declares Notion's API in
// the external-service catalogue. See `../google/server/index.ts` for the
// full rationale.
export default {
  contributions: [
    ConfigV2.Register({ descriptor: notionAuthConfig }),
    ExternalService(notionService),
  ],
} satisfies ServerPluginDefinition;
