import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { HttpError, implement } from "@plugins/infra/plugins/endpoints/server";
import { checkBoxOs } from "../core";
import {
  startFollowingMaintenance,
  stopFollowingMaintenance,
} from "./internal/after-maintenance";
import { boxOsCheckJob, boxOsCheckServerJob } from "./internal/job";
import { checkServerOs } from "./internal/probe";
import { boxOsReportKind } from "./internal/report-kind";
import { boxOsRowsServed } from "./internal/resource";

export { _deployServersOsExt } from "./internal/tables";

export default {
  description:
    "Owns the deploy_servers_ext_os side-table: each server's last OS probe — read over SSH as equin-inspect with the server's inspect key (one audited command: /etc/os-release, the running kernel and boot time, /var/run/reboot-required and its birth time, the reboot window's timer (loaded, running, next and last firing), the release's end of standard support from the box's distro-info table, apt's last list refresh (Ubuntu's update-success-stamp, else lists/partial), apt list --upgradable split into security and other, apt-cache policy caddy) or why it could not be read — with when each waiting security update (by package) and Caddy behind were first seen. deploy-box-os.check probes every server every six hours on main (the box sends no change signal); POST /api/deploy/servers/:id/os-check probes one now, and a maintenance run (the deployments' maintain verb) ending re-probes its server (deploy-box-os.check-server); one server failing never skips the others. The probe also reads apt's history: the newest session that installed or upgraded packages. A problem past its grace (a reboot the window failed to take, or with no scheduled window one pending 8 days, security updates waiting 2 days, apt's lists 2 days stale, Caddy behind a week, standard support ending within 30 days or past) files a box-os-behind report per server and problem (its scope — a server a site deploys to, or one with box access only — read from the registry at each probe, so a server with no site gets no Caddy-behind and a remedy that names no deploy).",
  contributions: [...boxOsRowsServed.declare, boxOsReportKind],
  httpRoutes: {
    [checkBoxOs.route]: implement(checkBoxOs, async ({ params }) => {
      if ((await checkServerOs(params.id)) === "not-found")
        throw new HttpError(404, "Not found");
    }),
  },
  register: [boxOsCheckJob, boxOsCheckServerJob],
  onReady: startFollowingMaintenance,
  onShutdown: stopFollowingMaintenance,
} satisfies ServerPluginDefinition;
