import { eq, sql } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { implement } from "@plugins/infra/plugins/endpoints/server";
import {
  acknowledgeHealthEndpoint,
  unacknowledgeHealthEndpoint,
} from "../../core";
import { _healthAcknowledgement } from "./tables";

export const handleAcknowledge = implement(
  acknowledgeHealthEndpoint,
  async ({ body }) => {
    await db
      .insert(_healthAcknowledgement)
      .values({
        rowId: body.rowId,
        ackKey: body.key,
        acknowledgedAt: sql`now()`,
      })
      .onConflictDoUpdate({
        target: _healthAcknowledgement.rowId,
        set: { ackKey: body.key, acknowledgedAt: sql`now()` },
      });
  },
);

export const handleUnacknowledge = implement(
  unacknowledgeHealthEndpoint,
  async ({ body }) => {
    await db
      .delete(_healthAcknowledgement)
      .where(eq(_healthAcknowledgement.rowId, body.rowId));
  },
);
