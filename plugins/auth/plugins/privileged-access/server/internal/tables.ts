import { sql } from "drizzle-orm";
import { check, index, uniqueIndex } from "drizzle-orm/pg-core";
import {
  defineEntity,
  defaultNow,
} from "@plugins/infra/plugins/entities/server";
import {
  mainWriteGateEntityRef,
  mainWriteWatchEntityRef,
  privilegedApproversEntityRef,
  privilegedAuditEntityRef,
  privilegedGrantsEntityRef,
} from "../../core";

// Main's write-gate watch list (phase 1 of
// research/2026-11-27-global-main-write-gate-privileged-access.md): one row
// per (method, route, caller, user agent), keyed by `watchKey` of those four,
// so the recorder upserts one row with one conflict target. Bounded by what
// keys it: the routes main serves × two callers × the user agents that call
// them (each cut to USER_AGENT_MAX).
const mainWriteWatch = defineEntity(mainWriteWatchEntityRef, {
  primaryKey: "key",
  columns: {
    count: { default: 0 },
    firstSeenAt: { default: defaultNow() },
    lastSeenAt: { default: defaultNow() },
  },
  indexes: (t) => [
    // The list's default order and its keyset pages.
    index("main_write_watch_last_seen_at_idx").on(t.lastSeenAt.desc(), t.key),
  ],
});

// drizzle-kit schema-glob discovery.
export const _mainWriteWatch = mainWriteWatch.table;

// Phase 2: the privileged-access primitive (approvers, grants, audit) and the
// gate's switch. Main's own records: excluded from forks (machine/internal/fork.ts), so
// a worktree starts with none and its passkeys (made for its own host) never
// mix with main's.

const grants = defineEntity(privilegedGrantsEntityRef, {
  primaryKey: "id",
  columns: {
    // No FK to the conversation or task: the record of who held access to
    // main outlives them.
    requestedAt: { default: defaultNow() },
    writes: { default: 0 },
  },
  indexes: (t) => [
    index("privileged_grants_requested_at_idx").on(t.requestedAt.desc(), t.id),
    // The gate finds a window by its token's hash.
    uniqueIndex("privileged_grants_token_idx").on(t.tokenSha256),
    // One live (waiting or open) grant per conversation, even when two
    // requests race past requestMainWrite's read.
    uniqueIndex("privileged_grants_live_per_conversation_idx")
      .on(t.conversationId)
      .where(sql`${t.state} IN ('requested', 'open')`),
    check(
      "privileged_grants_close_reason_iff_closed",
      sql`(${t.state} = 'closed') = (${t.closeReason} IS NOT NULL)`,
    ),
    check(
      "privileged_grants_open_has_token",
      sql`${t.state} <> 'open' OR (${t.tokenSha256} IS NOT NULL AND ${t.expiresAt} IS NOT NULL)`,
    ),
  ],
});
export const _privilegedGrants = grants.table;

const approvers = defineEntity(privilegedApproversEntityRef, {
  primaryKey: "credentialId",
  columns: { addedAt: { default: defaultNow() } },
});
export const _privilegedApprovers = approvers.table;

const audit = defineEntity(privilegedAuditEntityRef, {
  primaryKey: "id",
  columns: { at: { default: defaultNow() } },
  indexes: (t) => [
    index("privileged_audit_at_idx").on(t.at.desc(), t.id),
    // An approvers.change nonce is used once.
    uniqueIndex("privileged_audit_nonce_idx").on(t.nonce),
  ],
});
export const _privilegedAudit = audit.table;

const gate = defineEntity(mainWriteGateEntityRef, {
  primaryKey: "gate",
  columns: { changedAt: { default: defaultNow() } },
  indexes: (t) => [check("main_write_gate_one_row", sql`${t.gate} = 'main'`)],
});
export const _mainWriteGate = gate.table;
