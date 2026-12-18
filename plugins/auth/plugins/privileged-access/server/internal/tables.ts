import { sql } from "drizzle-orm";
import { check, index, uniqueIndex } from "drizzle-orm/pg-core";
import {
  defineEntity,
  defaultNow,
} from "@plugins/infra/plugins/entities/server";
import {
  mainWriteGateEntityRef,
  mainWriteWatchEntityRef,
  privilegedApproverChangesEntityRef,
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
    // One live (waiting or open) grant per conversation and kind, even when
    // two requests race past requestGrant's read.
    uniqueIndex("privileged_grants_live_per_conversation_kind_idx")
      .on(t.conversationId, t.kind)
      .where(sql`${t.state} IN ('requested', 'open')`),
    // Central's question for a checkout's write finds its open window here.
    index("privileged_grants_account_window_idx")
      .on(t.checkout, t.providerId)
      .where(sql`${t.kind} = 'account.write' AND ${t.state} = 'open'`),
    check(
      "privileged_grants_close_reason_iff_closed",
      sql`(${t.state} = 'closed') = (${t.closeReason} IS NOT NULL)`,
    ),
    // An open main.write window is found by its token; an open box.window
    // is opened on the box by its signed assertion, and an open account.write
    // keeps its assertion as the record of the signature (it hands nothing).
    check(
      "privileged_grants_open_has_credential",
      sql`${t.state} <> 'open' OR (${t.expiresAt} IS NOT NULL AND CASE ${t.kind} WHEN 'main.write' THEN ${t.tokenSha256} IS NOT NULL ELSE ${t.assertion} IS NOT NULL END)`,
    ),
    // A box window names its box and tier; nothing else does (COALESCE: a
    // NULL tier must fail the CHECK, not pass it as unknown). Tier 2 is a
    // site's run user, so it names its site; tier 3 (root on the server) may
    // name none: a server that hosts no site.
    check(
      "privileged_grants_box_scope_iff_box_window",
      sql`(${t.kind} = 'box.window') = COALESCE(${t.boxServerId} IS NOT NULL AND ${t.boxTier} IN (2, 3) AND (${t.boxTier} = 3 OR ${t.boxSite} IS NOT NULL), false)
        AND (${t.kind} = 'box.window' OR (${t.boxSite} IS NULL AND ${t.boxServerName} IS NULL))`,
    ),
    // An account window hands no token: central asks main per write.
    check(
      "privileged_grants_account_write_has_no_token",
      sql`${t.kind} <> 'account.write' OR ${t.tokenSha256} IS NULL`,
    ),
    // An account window names its checkout and account; nothing else does.
    check(
      "privileged_grants_account_scope_iff_account_write",
      sql`(${t.kind} = 'account.write') = COALESCE(${t.checkout} IS NOT NULL AND ${t.providerId} IS NOT NULL, false)
        AND (${t.checkout} IS NULL) = (${t.providerId} IS NULL)`,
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

// Every approvers.change main applied, as signed: pushed to each deployed
// box (apps/deploy/box-access) until it expires; 30 days (jobs.ts).
const approverChanges = defineEntity(privilegedApproverChangesEntityRef, {
  primaryKey: "nonce",
  indexes: (t) => [
    // The push reads the unexpired ones in issue order; retention by appliedAt.
    index("privileged_approver_changes_expires_at_idx").on(t.expiresAt),
    index("privileged_approver_changes_applied_at_idx").on(t.appliedAt),
  ],
});
export const _privilegedApproverChanges = approverChanges.table;

const gate = defineEntity(mainWriteGateEntityRef, {
  primaryKey: "gate",
  columns: { changedAt: { default: defaultNow() } },
  indexes: (t) => [check("main_write_gate_one_row", sql`${t.gate} = 'main'`)],
});
export const _mainWriteGate = gate.table;
