import { z } from "zod";
import { nullable } from "@plugins/fields/core";
import { dateField } from "@plugins/fields/plugins/date/plugins/config/core";
import { intField } from "@plugins/fields/plugins/int/plugins/config/core";
import { identifierField } from "@plugins/fields/plugins/identifier/plugins/config/core";
import {
  enumTextField,
  textField,
} from "@plugins/fields/plugins/text/plugins/config/core";
import { idKindField } from "@plugins/ids/core";
import { entityRef } from "@plugins/infra/plugins/entities/core";
import {
  liveCollection,
  type LiveRowsCollection,
} from "@plugins/network/plugins/live/core";
import { deployRequestIdKind } from "./id-kind";

/** Who asked: an agent through the CLI, or the deployment's own daily window. */
export const DEPLOY_REQUEST_SOURCES = ["agent", "window"] as const;
export type DeployRequestSource = (typeof DEPLOY_REQUEST_SOURCES)[number];

/**
 * - `pending` — waiting for a run (none started yet, or the server was busy).
 * - `deploying` — an update run that will ship it is in flight (`runId`).
 * - `live` — the site runs a commit that contains `needSha`.
 * - `failed` / `needs-approval` — the run that took it ended so; never retried
 *   (a retry would turn a broken deploy into a flaky one).
 */
export const DEPLOY_REQUEST_STATUSES = [
  "pending",
  "deploying",
  "live",
  "failed",
  "needs-approval",
] as const;
export type DeployRequestStatus = (typeof DEPLOY_REQUEST_STATUSES)[number];

export const OPEN_DEPLOY_REQUEST_STATUSES = [
  "pending",
  "deploying",
] as const satisfies readonly DeployRequestStatus[];

export function isOpenRequestStatus(
  s: DeployRequestStatus,
): s is (typeof OPEN_DEPLOY_REQUEST_STATUSES)[number] {
  return s === "pending" || s === "deploying";
}

/**
 * A request's fields, in column order — `deploy_requests` is built from them.
 * "This deployment must run at least `needSha`", a commit already on main.
 */
export const deployRequestFields = {
  id: idKindField(deployRequestIdKind),
  deploymentId: textField({ label: "Site" }),
  /** The commit that must be live — always one `refs/heads/main` holds. */
  needSha: identifierField({ label: "Commit" }),
  source: enumTextField(DEPLOY_REQUEST_SOURCES, {
    label: "Source",
    options: {
      agent: { label: "Agent" },
      window: { label: "Auto-update window" },
    },
  }),
  /** The asking conversation (`CONVERSATION_ID`), null for the window or a terminal. */
  requestedBy: nullable(textField({ label: "Requested by" })),
  status: enumTextField(DEPLOY_REQUEST_STATUSES, {
    label: "Status",
    primary: true,
    options: {
      pending: { label: "Waiting", variant: "attention" },
      deploying: { label: "Deploying", variant: "live" },
      live: { label: "Live", variant: "success" },
      failed: { label: "Failed", variant: "failed" },
      "needs-approval": { label: "Needs approval", variant: "attention" },
    },
  }),
  /** The update run that took it (`drun-…`), null while pending or when already live. */
  runId: nullable(identifierField({ label: "Deploy run" })),
  /** Why it ended as it did — the run's own words on a failure. */
  message: nullable(textField({ label: "Message" })),
  /**
   * How many runs took it. A run that succeeded without containing `needSha`
   * (it pinned a bundle built before the commit landed) puts the request back
   * once; a second miss fails it rather than deploying in a loop.
   */
  attempts: intField({ label: "Attempts" }),
  createdAt: dateField({ label: "Requested" }),
  finishedAt: nullable(dateField({ label: "Finished" })),
};

export const deployRequestsEntityRef = entityRef(
  "deploy_requests",
  deployRequestFields,
);

/**
 * Every deploy request, newest first — a site's Requests section scopes it to
 * its deployment (`scoped({ where: { deploymentId } })`). The change feed
 * drives it.
 */
export const deployRequests = liveCollection("deploy.requests", {
  from: deployRequestsEntityRef,
  pick: [
    "deploymentId",
    "status",
    "source",
    "requestedBy",
    "needSha",
    "createdAt",
    "finishedAt",
  ],
  carry: { pick: ["id", "runId", "message", "attempts"] },
  id: "id",
  sortable: ["createdAt", "status"],
  default: { orderBy: [["createdAt", "desc"]], limit: 50 },
  maxLimit: 200,
  // The Requests section's custom columns sort and filter the live window.
  scopedColumns: true,
});

export type DeployRequest =
  typeof deployRequests extends LiveRowsCollection<infer R> ? R : never;

/** What `./equin deploy update` reads back while it waits. */
export const DeployRequestStateSchema = z.object({
  id: z.string(),
  status: z.enum(DEPLOY_REQUEST_STATUSES),
  runId: z.string().nullable(),
  message: z.string().nullable(),
});
export type DeployRequestState = z.infer<typeof DeployRequestStateSchema>;

/**
 * The Postgres channel every change of a request is announced on (payload:
 * its id) — what `./equin deploy update` LISTENs to while it waits.
 */
export const DEPLOY_REQUESTS_CHANNEL = "deploy_requests";
