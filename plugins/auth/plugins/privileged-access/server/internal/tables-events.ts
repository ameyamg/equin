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

/** An approvers.change was applied on main (its row is in privileged_approver_changes). */
export interface ApproversChangedPayload {
  nonce: string;
  [key: string]: unknown;
}

// Emitted by changeApprovers (approvers.ts) in its transaction: a consumer
// holding its own copy of the approvers — each deployed box
// (apps/deploy/box-access) — applies it there too.
export const { event: approversChanged, table: _approversChangedTriggers } =
  defineTriggerEvent<ApproversChangedPayload>({
    name: "privilegedAccess.approversChanged",
    filters: {},
  });
