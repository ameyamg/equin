import { db } from "@plugins/database/server";
import { HttpError } from "@plugins/infra/plugins/endpoints/server";
import { implementMachine } from "@plugins/infra/plugins/endpoints/machine";
import {
  approveGrant as approveGrantEndpoint,
  closeGrant as closeGrantEndpoint,
  denyGrant as denyGrantEndpoint,
} from "../../core";
import {
  announceAccountWindows,
  approveGrant,
  closeGrant,
  denyGrant,
  expectedSite,
  readGrant,
  expireWindowJob,
  refusedAs409,
  requireUserBrowser,
} from "../../server";
import { closedByUserText, deniedText, openedText, tellAgent } from "./tell";

export const handleApproveGrant = implementMachine(
  approveGrantEndpoint,
  async ({ params, body, req }) => {
    requireUserBrowser(req);
    try {
      return await refusedAs409(() =>
        approveGrant(db, params.grantId, body, expectedSite(), new Date(), {
          scheduleExpiry: async (grant, expiresAt) => {
            await expireWindowJob.enqueue(
              { grantId: grant.id },
              { runAt: expiresAt },
            );
          },
          deliver: (grant, opened) => {
            // Announced as soon as it is open, before the (slow) telling: the
            // checkout's backend holds main's answer until main announces, so
            // a main that died while telling would leave its banner off.
            announceAccountWindows([grant]);
            return tellAgent(grant, openedText(grant, opened));
          },
        }),
      );
    } finally {
      // Closed again at once (not delivered, or the telling threw), or refused:
      // the checkout's banner reads where the grant stands now either way.
      const grant = await readGrant(db, params.grantId);
      if (grant !== null) announceAccountWindows([grant]);
    }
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
    announceAccountWindows([closed]);
    await tellAgent(closed, closedByUserText(closed));
  },
);
