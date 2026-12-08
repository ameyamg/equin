import { defineIdKind, type IdOf } from "@plugins/ids/core";

/** One deploy request (`deploy_requests.id`): `dreq-<ms>-<≤6>`. */
export const deployRequestIdKind = defineIdKind({
  prefix: "dreq",
  label: "Deploy request",
});

export type DeployRequestId = IdOf<typeof deployRequestIdKind>;
