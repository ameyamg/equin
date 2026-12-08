import type {
  Deployment,
  DeployRun,
} from "@plugins/apps/plugins/deploy/plugins/deployments/core";

/**
 * What the OS row's maintenance control shows for one server, from the
 * server's sites and every deployment's latest run (`deploy.runs`).
 *
 * - `site`: the deployment a maintenance runs on — its health gate closes the
 *   run (the oldest site on the server); null when the server has none.
 * - `last`: the server's newest maintenance run while it is still some site's
 *   latest run (a later deploy of that site replaces it in the live view;
 *   the site's history keeps it).
 * - `blocked`: why a maintenance cannot start now, or null.
 */
export interface MaintenanceView {
  site: Deployment | null;
  last: DeployRun | null;
  blocked: string | null;
}

export function maintenanceView(
  serverId: string,
  sites: readonly Deployment[],
  runs: Readonly<Record<string, DeployRun>>,
): MaintenanceView {
  const onServer = Object.values(runs).filter((r) => r.serverId === serverId);
  const last =
    onServer
      .filter((r) => r.verb === "maintain")
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] ?? null;
  const site =
    [...sites].sort(
      (a, b) =>
        a.createdAt.getTime() - b.createdAt.getTime() ||
        a.id.localeCompare(b.id),
    )[0] ?? null;
  const busy = onServer.find((r) => r.status === "running");
  const blocked =
    site === null
      ? "No site on this server: a maintenance ends with a site's health check"
      : busy !== undefined
        ? `The ${busy.verb} of "${busy.compositionId}" is running on this server`
        : null;
  return { site, last, blocked };
}
