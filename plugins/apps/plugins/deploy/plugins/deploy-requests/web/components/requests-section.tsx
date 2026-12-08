import { useMemo, type ReactNode } from "react";
import {
  DataView,
  defineDataView,
  fieldOverrides,
  liveDataSource,
} from "@plugins/primitives/plugins/data-view/web";
import { deployRequests, type DeployRequest } from "../../core";

// Marker scraped by codegen (data-views.generated.ts). Must live in web/**.
const DEPLOY_REQUESTS_VIEW = defineDataView("deploy.deployment.requests");

const requestsSource = liveDataSource(deployRequests, {
  surface: DEPLOY_REQUESTS_VIEW,
  searchable: ["needSha", "requestedBy"],
});

const overrides = fieldOverrides(deployRequests, {
  deploymentId: { visible: false, filterable: false, groupable: false },
  needSha: { width: "7rem" },
  status: { width: "8rem" },
  source: { width: "9rem" },
  createdAt: { width: "7rem" },
  finishedAt: { width: "7rem" },
});

/**
 * **Deploy requests** — who asked for this site to run which commit (an
 * agent's `./equin deploy update`, or the auto-update window), and what came
 * of it: waiting, deploying in which run, live, or failed in the run's words.
 */
export function RequestsSection({
  deploymentId,
}: {
  deploymentId: string;
}): ReactNode {
  const source = useMemo(
    () => requestsSource.scoped({ where: { deploymentId } }),
    [deploymentId],
  );
  return (
    <DataView<DeployRequest>
      source={source}
      overrides={overrides}
      views={["table"]}
      defaultView="table"
      emptyState={<>No deploy requests yet.</>}
    />
  );
}
