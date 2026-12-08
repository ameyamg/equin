import { sql } from "drizzle-orm";
import { index } from "drizzle-orm/pg-core";
import {
  defineEntity,
  defaultNow,
} from "@plugins/infra/plugins/entities/server";
import { defineExtension } from "@plugins/infra/plugins/entity-extensions/server";
import { _deployDeployments } from "@plugins/apps/plugins/deploy/plugins/deployments/server";
// The specific modules, not the `core` barrel: drizzle-kit loads this file.
import { deployRequestsEntityRef } from "../../core/internal/requests";
import { autoUpdateShape } from "../../core/internal/auto-update";

// "This deployment must run at least `needSha`" — filed by an agent or the
// window, settled by the drainer (`drain.ts`), the only writer after the INSERT.
const deployRequestsEntity = defineEntity(deployRequestsEntityRef, {
  primaryKey: "id",
  columns: {
    deploymentId: {
      references: {
        column: () => _deployDeployments.id,
        onDelete: "cascade",
      },
    },
    status: { default: "pending" },
    attempts: { default: 0 },
    createdAt: { default: defaultNow() },
  },
  indexes: (t) => [
    index("deploy_requests_deployment_created_idx").on(
      t.deploymentId,
      t.createdAt.desc(),
    ),
    // The drainer's read: the open requests, a handful at most.
    index("deploy_requests_open_idx")
      .on(t.deploymentId)
      .where(sql`${t.status} IN ('pending', 'deploying')`),
  ],
});

export const _deployRequests = deployRequestsEntity.table;

// A deployment's auto-update window: user-set, deleted with the deployment.
export const autoUpdate = defineExtension(
  _deployDeployments,
  "auto_update",
  autoUpdateShape,
);
// Re-exported so drizzle-kit discovers the underlying pgTable.
export const _deployDeploymentsAutoUpdateExt = autoUpdate.table;
