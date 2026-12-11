import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { importTweakcnTheme } from "../core";
import { handleImport } from "./internal/handle-import";
import { ExternalService } from "@plugins/integrations/plugins/billing/server";
import { tweakcnService } from "./internal/service";

export default {
  description:
    "Imports tweakcn themes by id: fetches one from tweakcn.com, converts it into token-group fragments, and saves it as a saved theme.",
  httpRoutes: {
    [importTweakcnTheme.route]: handleImport,
  },
  contributions: [ExternalService(tweakcnService)],
} satisfies ServerPluginDefinition;
