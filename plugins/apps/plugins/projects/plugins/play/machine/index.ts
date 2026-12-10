import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { machineHandler } from "@plugins/infra/plugins/endpoints/machine";
import { getProjectPlayFile } from "@plugins/apps/plugins/projects/plugins/shell/core";
import { serveProjectPlayFile } from "./internal/serve";

export default {
  description:
    "Serves a project's web export for Play: GET /api/projects/:project/play/:file (content, on project-<id>.content.localhost) streams one file of the folder the project's manifest names (app.dir, in the repository's own checkout) with Cross-Origin-Opener-Policy same-origin and Cross-Origin-Embedder-Policy require-corp, so the page opened top-level is cross-origin isolated (a threaded export's SharedArrayBuffer); ETag + no-cache, so a rebuilt export is picked up.",
  httpRoutes: {
    [getProjectPlayFile.route]: machineHandler(
      getProjectPlayFile,
      serveProjectPlayFile,
    ),
  },
} satisfies MachinePluginDefinition;
