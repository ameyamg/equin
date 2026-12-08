import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { implement } from "@plugins/infra/plugins/endpoints/server";
import { IdKinds } from "@plugins/ids/server";
import { deployRequestIdKind, fileDeployRequest, setAutoUpdate } from "../core";
import {
  deployRequestsDrainJob,
  drainOnMainAdvance,
  startDraining,
  stopDraining,
} from "./internal/drain";
import { fileAgentRequest } from "./internal/file";
import { autoUpdatesServed, deployRequestsServed } from "./internal/resources";
import { handleSetAutoUpdate } from "./internal/set-auto-update";
import { deployRequestsWindowJob } from "./internal/window";

export {
  _deployDeploymentsAutoUpdateExt,
  _deployRequests,
} from "./internal/tables";

export default {
  description:
    "Owns deploy_requests and the deploy_deployments_ext_auto_update side-table. POST /api/deploy/requests (agentWrite deploy-request — `./equin deploy update <composition>`) files 'this site must run at least <commit on main>' (default main's tip; refused for a commit main does not hold), answering live at once when the site already runs it. deploy-requests.drain (keyed per deployment; enqueued by a filing, by every deploy run's end and at boot) settles each open request from the run that took it — live when what it shipped holds the commit, put back once when it does not, failed / needs-approval in the run's own words, never retried — and starts ONE update run (startDeployRun) for everything still waiting, leaving it waiting on a 409 (the server busy). deploy-requests.window (hourly, main only) files a window request once a local day for every deployment whose auto-update hour has come on its zone's clock and which runs a commit of main behind its tip; a request is never deployed from a dirty main checkout (needs-approval) and waiting requests are re-drained when main advances; PUT /api/deploy/deployments/:id/auto-update sets it. Serves deploy.requests and deploy.auto-updates.",
  httpRoutes: {
    [fileDeployRequest.route]: implement(fileDeployRequest, ({ body }) =>
      fileAgentRequest(body),
    ),
    [setAutoUpdate.route]: handleSetAutoUpdate,
  },
  contributions: [
    IdKinds.Kind({ kind: deployRequestIdKind }),
    ...deployRequestsServed.declare,
    ...autoUpdatesServed.declare,
  ],
  register: [
    deployRequestsDrainJob,
    deployRequestsWindowJob,
    drainOnMainAdvance,
  ],
  onReady: startDraining,
  onShutdown: stopDraining,
} satisfies ServerPluginDefinition;
