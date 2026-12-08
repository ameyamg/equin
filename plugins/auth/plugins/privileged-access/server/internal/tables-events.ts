import { defineTriggerEvent } from "@plugins/infra/plugins/events/server";
import type { GrantCloseReason, GrantKind } from "../../core";

/** A grant that was waiting or open has closed (any reason). */
export interface GrantClosedPayload {
  grantId: string;
  kind: GrantKind;
  reason: GrantCloseReason;
  /** Whether it had been open (a waiting request closed was never usable). */
  wasOpen: boolean;
  [key: string]: unknown;
}

// Emitted by every close (grants.ts): a consumer whose window lives
// elsewhere — a box.window lives on the box (apps/deploy/box-access) — ends
// it there. No filter columns: a subscriber reads `kind`.
export const { event: grantClosed, table: _grantClosedTriggers } =
  defineTriggerEvent<GrantClosedPayload>({
    name: "privilegedAccess.grantClosed",
    filters: {},
  });
