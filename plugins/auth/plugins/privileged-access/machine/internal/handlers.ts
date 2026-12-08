import { db } from "@plugins/database/server";
import { HttpError } from "@plugins/infra/plugins/endpoints/server";
import { implementMachine } from "@plugins/infra/plugins/endpoints/machine";
import {
  approveGrant as approveGrantEndpoint,
  closeGrant as closeGrantEndpoint,
  denyGrant as denyGrantEndpoint,
} from "../../core";
import {
  approveGrant,
  closeGrant,
  denyGrant,
  expectedSite,
  expireWindowJob,
  refusedAs409,
  requireUserBrowser,
} from "../../server";
import { closedByUserText, deniedText, openedText, tellAgent } from "./tell";

export const handleApproveGrant = implementMachine(
  approveGrantEndpoint,
  async ({ params, body, req }) => {
    requireUserBrowser(req);
    const out = await refusedAs409(() =>
      approveGrant(db, params.grantId, body, expectedSite(), new Date(), {
        scheduleExpiry: async (grant, expiresAt) => {
          await expireWindowJob.enqueue(
            { grantId: grant.id },
            { runAt: expiresAt },
          );
        },
        deliver: (grant, token) =>
          // `expiresAt` is set on an opened grant (a CHECK holds it).
          tellAgent(
            grant,
            openedText(grant, token, grant.expiresAt ?? new Date()),
          ),
      }),
    );
    return out;
  },
);

export const handleDenyGrant = implementMachine(
  denyGrantEndpoint,
  async ({ params, body, req }) => {
    requireUserBrowser(req);
    const denied = await denyGrant(db, params.grantId, body.note, new Date());
    if (denied === null)
      throw new HttpError(409, "This request is no longer waiting.");
    // A denial the agent cannot hear (closed meanwhile) needs no telling.
    await tellAgent(denied, deniedText(denied));
  },
);

export const handleCloseGrant = implementMachine(
  closeGrantEndpoint,
  async ({ params, req }) => {
    requireUserBrowser(req);
    const closed = await closeGrant(db, params.grantId, "user", new Date());
    if (closed === null)
      throw new HttpError(409, "This window is already closed.");
    await tellAgent(closed, closedByUserText(closed));
  },
);
