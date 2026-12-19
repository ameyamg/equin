import { z } from "zod";
import { nullable, type FieldsRecord } from "@plugins/fields/core";
import { boolField } from "@plugins/fields/plugins/bool/plugins/config/core";
import { dateField } from "@plugins/fields/plugins/date/plugins/config/core";
import { intField } from "@plugins/fields/plugins/int/plugins/config/core";
import {
  enumTextField,
  textField,
} from "@plugins/fields/plugins/text/plugins/config/core";
import { defineIdKind, idKindField, type IdOf } from "@plugins/ids/core";
import { entityRef } from "@plugins/infra/plugins/entities/core";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import {
  liveCollection,
  liveValue,
  type LiveRowsCollection,
} from "@plugins/network/plugins/live/core";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import {
  conversationIdKind,
  taskIdKind,
} from "@plugins/tasks/plugins/task-ids/core";

/** A privileged grant (`privileged_grants.id`), minted by `request_main_write` / `request_account_write`. */
export const privilegedGrantIdKind = defineIdKind({
  prefix: "pgr",
  label: "Privileged grant",
});
export type PrivilegedGrantId = IdOf<typeof privilegedGrantIdKind>;

/** One line of the privileged-access audit (`privileged_audit.id`). */
export const privilegedAuditIdKind = defineIdKind({
  prefix: "pau",
  label: "Privileged audit entry",
});

/** The default window an agent asks for, and the most it may ask for. */
export const MAIN_WRITE_DEFAULT_MINUTES = 60;
export const MAIN_WRITE_MAX_MINUTES = 12 * 60;
/** Approver passkeys main holds at most: the live list is read whole under it. */
export const APPROVERS_MAX = 20;
/**
 * How long a signed `approvers.change` may be applied: main applies it at
 * once, and each deployed box when main pushes it there
 * (apps/deploy/box-access's approvers push). A box main cannot reach within
 * it learns the change at its next deploy (converge rewrites its approvers).
 */
export const APPROVERS_CHANGE_TTL_MS = 60 * 60_000;
/**
 * The longest reason an agent may give: ONE short line. It is what the user
 * reads before a Touch ID (the health report's row, the request's card) and
 * what the approval signs, so it must read at a glance — the steps and the
 * detail belong in the conversation that asks. A longer one is refused.
 */
export const GRANT_REASON_MAX = 80;
/** The longest note the user may send the agent with a Deny. */
export const GRANT_DENY_NOTE_MAX = 2000;

/**
 * What a grant unlocks:
 * - `main.write` — writes to main, checked by main's gate (a token);
 * - `box.window` — commands on a deployed site's box as tier 2 (the site's
 *   run user) or 3 (root), checked by the box itself (the signed statement);
 * - `account.write` — live writes to one of the user's real accounts (a
 *   provider: `google`, …) from ONE agent checkout: central hands that
 *   checkout a token narrowed to a write it names, once main logged it
 *   (D16 part B).
 */
export const GRANT_KINDS = [
  "main.write",
  "box.window",
  "account.write",
] as const;
export type GrantKind = (typeof GRANT_KINDS)[number];

/** An auth provider id, as an account window names it (`google`). */
export const PROVIDER_ID_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;
/** The longest description of one write (`POST threads.modify 18c…`) the audit keeps. */
export const WRITE_WHAT_MAX = 300;

/**
 * Where a grant stands:
 * - `requested` — the agent asked; waiting on the user;
 * - `open` — approved: its token writes to main until `expiresAt`, unless closed first;
 * - `denied` — the user said no;
 * - `closed` — it was open (or requested) and ended: see `closeReason`.
 */
export const GRANT_STATES = ["requested", "open", "denied", "closed"] as const;
export type GrantState = (typeof GRANT_STATES)[number];

/**
 * Why a grant closed:
 * - `released` — the agent handed it back (`release_main_write` / `release_account_write`);
 * - `session-ended` — its conversation closed;
 * - `expired` — its time ran out;
 * - `user` — the user clicked Close now;
 * - `not-delivered` — approved, but the agent could not be told (its token
 *   or, for an account window, that it is open).
 */
export const GRANT_CLOSE_REASONS = [
  "released",
  "session-ended",
  "expired",
  "user",
  "not-delivered",
] as const;
export type GrantCloseReason = (typeof GRANT_CLOSE_REASONS)[number];

/**
 * Where a box window is, as the user reads it: its site when it names one,
 * else the server (its name as the registry held it when the window was
 * asked; the id for a grant from before the name was recorded).
 */
export function boxWindowPlace(grant: {
  boxSite: string | null;
  boxServerName: string | null;
  boxServerId: string | null;
}): string {
  return grant.boxSite ?? grant.boxServerName ?? grant.boxServerId ?? "?";
}

/** A grant in a few words, as its id chip reads it: "Main write", "Tier 2 on <site>", "Tier 3 on <server>", "Live writes to google". */
export function grantTitle(grant: {
  kind: GrantKind;
  boxSite: string | null;
  boxServerName: string | null;
  boxServerId: string | null;
  boxTier: number | null;
  providerId: string | null;
}): string {
  switch (grant.kind) {
    case "main.write":
      return "Main write";
    case "box.window":
      return `Tier ${grant.boxTier ?? "?"} on ${boxWindowPlace(grant)}`;
    case "account.write":
      return `Live writes to ${grant.providerId ?? "?"}`;
  }
}

/** How an approval was made: a passkey's signature, or a plain click (no passkey yet on a browser without one). */
export const APPROVAL_METHODS = ["passkey", "click"] as const;

export const grantFields = {
  id: idKindField(privilegedGrantIdKind),
  /** What it unlocks (`GRANT_KINDS`): writes to main, a window on a deployed site's box (D6 tiers 2 and 3), or live writes to a real account from one checkout (D16 B). */
  kind: enumTextField(GRANT_KINDS, {
    label: "Kind",
    options: {
      "main.write": { label: "Change main" },
      "box.window": { label: "Box window" },
      "account.write": { label: "Live account writes" },
    },
  }),
  conversationId: idKindField(conversationIdKind, { label: "Conversation" }),
  taskId: idKindField(taskIdKind, { label: "Task" }),
  reason: textField({ label: "Reason", primary: true }),
  minutes: intField({ label: "Minutes", filterable: false }),
  state: enumTextField(GRANT_STATES, {
    label: "State",
    options: {
      requested: { label: "Waiting for you" },
      open: { label: "Open" },
      denied: { label: "Denied" },
      closed: { label: "Closed" },
    },
  }),
  closeReason: nullable(
    enumTextField(GRANT_CLOSE_REASONS, {
      label: "Closed because",
      options: {
        released: { label: "Handed back" },
        "session-ended": { label: "Session ended" },
        expired: { label: "Time ran out" },
        user: { label: "Closed by you" },
        "not-delivered": { label: "Not delivered" },
      },
    }),
  ),
  requestedAt: dateField({ label: "Asked", filterable: false }),
  decidedAt: nullable(dateField({ label: "Decided", filterable: false })),
  expiresAt: nullable(dateField({ label: "Expires", filterable: false })),
  closedAt: nullable(dateField({ label: "Closed", filterable: false })),
  approval: nullable(enumTextField(APPROVAL_METHODS, { label: "Approved by" })),
  /** The passkey that signed the approval. */
  approverCredentialId: nullable(textField({ label: "Passkey" })),
  denyNote: nullable(textField({ label: "Note" })),
  /** A `box.window`'s server (`deploy_servers.id`): the box that verifies it. */
  boxServerId: nullable(textField({ label: "Server" })),
  /** A `box.window`'s site (its composition), as the agent named it. Null on a tier-3 window asked by server (a machine that hosts no site). */
  boxSite: nullable(textField({ label: "Site" })),
  /** A `box.window`'s tier: 2 (the site's run user) or 3 (root). */
  boxTier: nullable(intField({ label: "Tier", filterable: false })),
  /**
   * A `box.window`'s approval as the box verifies it: the passkey assertion
   * (credential, client data, authenticator data, signature) of `statement`,
   * JSON. Not a secret — it opens nothing without the window key, and only on
   * the box and conversation it names.
   */
  assertion: nullable(textField()),
  /** sha256 (hex) of the window's token: the token itself is never stored. */
  tokenSha256: nullable(textField()),
  /** The canonical statement the approval signed (or the click recorded). */
  statement: nullable(textField({ label: "Statement" })),
  /**
   * `account.write` only: the agent checkout (its attempt id — the checkout a
   * worktree is named after) whose backends may write, and the account's
   * provider. Null on every other kind (a CHECK holds it).
   */
  checkout: nullable(textField({ label: "Checkout" })),
  providerId: nullable(textField({ label: "Account" })),
  writes: intField({ label: "Writes", filterable: false }),
  lastWriteAt: nullable(dateField({ label: "Last write", filterable: false })),
  /**
   * A `box.window`'s server by name, as the servers registry held it when the
   * window was asked — resolved by `request_box_window`, never supplied by the
   * agent. Display only (the signed statement names the server's id): what
   * the card says for a window on a server with no site. Null on other kinds
   * and on a grant from before it was recorded. Last: field order is column
   * order.
   */
  boxServerName: nullable(textField({ label: "Server name" })),
} satisfies FieldsRecord;

export const privilegedGrantsEntityRef = entityRef(
  "privileged_grants",
  grantFields,
);

/** Every grant, newest first; one by id for its card. Main-only (excluded from forks). */
export const privilegedGrants = liveCollection("privileged-access.grants", {
  // Its list's DataView surface: custom columns sort and filter in SQL.
  scopedColumns: true,
  from: privilegedGrantsEntityRef,
  pick: [
    "kind",
    "boxServerId",
    "boxServerName",
    "boxSite",
    "boxTier",
    "conversationId",
    "taskId",
    "reason",
    "minutes",
    "state",
    "closeReason",
    "requestedAt",
    "decidedAt",
    "expiresAt",
    "closedAt",
    "approval",
    "denyNote",
    "checkout",
    "providerId",
    "writes",
    "lastWriteAt",
  ],
  carry: { pick: ["id", "statement", "approverCredentialId"] },
  id: "id",
  sortable: ["requestedAt"],
  default: { orderBy: [["requestedAt", "desc"]], limit: 50 },
  maxLimit: 500,
});
export type PrivilegedGrantRow =
  typeof privilegedGrants extends LiveRowsCollection<infer R> ? R : never;

/** What an approver may sign: a `primary` signs grants and approver changes; a `recovery` one only approver changes. */
export const APPROVER_ROLES = ["primary", "recovery"] as const;
export type ApproverRole = (typeof APPROVER_ROLES)[number];

export const approverFields = {
  /** The WebAuthn credential id, base64url. */
  credentialId: textField({ label: "Credential" }),
  /** The credential's public key: SubjectPublicKeyInfo DER, base64url (ES256). */
  publicKey: textField(),
  role: enumTextField(APPROVER_ROLES, {
    label: "Role",
    options: {
      primary: { label: "Approves" },
      recovery: { label: "Recovery only" },
    },
  }),
  /** The relying party the passkey was made for (the host it lives on). */
  rpId: textField({ label: "Site" }),
  label: textField({ label: "Name", primary: true }),
  addedAt: dateField({ label: "Added", filterable: false }),
  lastUsedAt: nullable(dateField({ label: "Last used", filterable: false })),
} satisfies FieldsRecord;

export const privilegedApproversEntityRef = entityRef(
  "privileged_approvers",
  approverFields,
);

/** Every approver passkey (a handful). */
export const privilegedApprovers = liveCollection(
  "privileged-access.approvers",
  {
    // Its list's DataView surface: custom columns sort and filter in SQL.
    scopedColumns: true,
    from: privilegedApproversEntityRef,
    pick: ["role", "rpId", "label", "addedAt", "lastUsedAt"],
    carry: { pick: ["credentialId"] },
    id: "credentialId",
    sortable: ["addedAt"],
    default: { orderBy: [["addedAt", "asc"]], limit: 20 },
    maxLimit: 40,
  },
);
export type PrivilegedApproverRow =
  typeof privilegedApprovers extends LiveRowsCollection<infer R> ? R : never;

export const AUDIT_EVENTS = [
  "approver.added",
  "approver.removed",
  "grant.requested",
  "grant.approved",
  "grant.denied",
  "grant.closed",
  "write.allowed",
  "write.refused",
  "enforce.changed",
] as const;
export type AuditEvent = (typeof AUDIT_EVENTS)[number];

export const auditFields = {
  id: idKindField(privilegedAuditIdKind),
  at: dateField({ label: "When", filterable: false }),
  event: enumTextField(AUDIT_EVENTS, { label: "Event" }),
  grantId: nullable(idKindField(privilegedGrantIdKind, { label: "Grant" })),
  /** One line saying what happened (a route, a passkey's name, a reason). */
  detail: textField({ label: "Detail", primary: true }),
  /** An approvers.change nonce, refused once seen. */
  nonce: nullable(textField()),
} satisfies FieldsRecord;

export const privilegedAuditEntityRef = entityRef(
  "privileged_audit",
  auditFields,
);

/** The audit, newest first. */
export const privilegedAudit = liveCollection("privileged-access.audit", {
  // Its list's DataView surface: custom columns sort and filter in SQL.
  scopedColumns: true,
  from: privilegedAuditEntityRef,
  pick: ["at", "event", "grantId", "detail"],
  carry: { pick: ["id"] },
  id: "id",
  sortable: ["at"],
  default: { orderBy: [["at", "desc"]], limit: 100 },
  maxLimit: 500,
});

/**
 * Every approvers.change main applied, as signed: what main pushes to each
 * deployed box (apps/deploy/box-access), which verifies the signature itself.
 * Kept 30 days, past any change's {@link APPROVERS_CHANGE_TTL_MS}; not served
 * live. Not a secret: a signed change only does what it says.
 */
export const approverChangeFields = {
  /** The statement's grantId: `nonce-<32 hex>`. */
  nonce: textField(),
  /** The canonical statement the passkey signed. */
  statement: textField(),
  /** The signing passkey's assertion, each binary part base64url. */
  credentialId: textField(),
  clientDataJSON: textField(),
  authenticatorData: textField(),
  signature: textField(),
  issuedAt: dateField({ filterable: false }),
  expiresAt: dateField({ filterable: false }),
  appliedAt: dateField({ filterable: false }),
} satisfies FieldsRecord;

export const privilegedApproverChangesEntityRef = entityRef(
  "privileged_approver_changes",
  approverChangeFields,
);

/**
 * The one row of the gate's switch (`gate = "main"`): a name, not a record id —
 * the switch is a singleton, never minted.
 */
export const GATE_ROW_ID = "main";

export const gateFields = {
  gate: textField(),
  /** Refuse (true) or only list (false) a tool's write on main without an open window. */
  enforce: boolField({ label: "Enforce" }),
  changedAt: dateField({ label: "Changed", filterable: false }),
} satisfies FieldsRecord;

export const mainWriteGateEntityRef = entityRef("main_write_gate", gateFields);

/** The gate's switch, one row (absent = never switched: watch mode). */
export const mainWriteGate = liveCollection("privileged-access.gate", {
  from: mainWriteGateEntityRef,
  pick: ["enforce", "changedAt"],
  carry: { pick: ["gate"] },
  id: "gate",
  sortable: ["changedAt"],
  default: { orderBy: [["changedAt", "desc"]], limit: 1 },
  maxLimit: 2,
});

// ── Writes ─────────────────────────────────────────────────────────────────

/** A WebAuthn assertion, each binary part base64url. */
export const PasskeyProofSchema = z.object({
  kind: z.literal("passkey"),
  credentialId: z.string().min(1),
  clientDataJSON: z.string().min(1),
  authenticatorData: z.string().min(1),
  signature: z.string().min(1),
});
export type PasskeyProof = z.infer<typeof PasskeyProofSchema>;

export const ApproveGrantBodySchema = z.object({
  /** The canonical statement the browser built (and signed). */
  statement: z.string().min(1),
  proof: z.discriminatedUnion("kind", [
    PasskeyProofSchema,
    z.object({ kind: z.literal("click") }),
  ]),
});
export type ApproveGrantBody = z.infer<typeof ApproveGrantBodySchema>;

/** What an approval did. */
export const ApproveGrantResponseSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("opened"), expiresAt: z.string() }),
  /** Approved, but the agent could not be told: the window is closed again. */
  z.object({ kind: z.literal("not-delivered"), message: z.string() }),
]);

/**
 * Approve a requested grant: the browser's statement and its proof. Delivers
 * the window's token to the agent (an event turn), so it needs the computer.
 */
export const approveGrant = defineEndpoint({
  route: "POST /api/privileged-access/grants/:grantId/approve",
  body: ApproveGrantBodySchema,
  response: ApproveGrantResponseSchema,
  needsMachine: { feature: "Approving an agent's access to main" },
});

/** Deny a requested grant (with an optional note the agent reads). */
export const denyGrant = defineEndpoint({
  route: "POST /api/privileged-access/grants/:grantId/deny",
  body: z.object({ note: z.string().max(GRANT_DENY_NOTE_MAX).optional() }),
  needsMachine: { feature: "Answering an agent's request for access to main" },
});

/** Close an open window now (the user's Close now). The agent is told. */
export const closeGrant = defineEndpoint({
  route: "POST /api/privileged-access/grants/:grantId/close",
  needsMachine: { feature: "Closing an agent's access to main" },
});

/**
 * Register the FIRST approver passkey (`navigator.credentials.create`), only
 * while none exists: every later change is an `approvers.change` statement
 * signed by an existing one.
 */
export const bootstrapApprover = defineEndpoint({
  route: "POST /api/privileged-access/approvers/bootstrap",
  body: z.object({
    credentialId: z.string().min(1),
    publicKey: z.string().min(1),
    clientDataJSON: z.string().min(1),
    authenticatorData: z.string().min(1),
    label: z.string().min(1).max(200),
  }),
});

/** Add or remove an approver: an `approvers.change` statement signed by an existing approver. */
export const changeApprovers = defineEndpoint({
  route: "POST /api/privileged-access/approvers/change",
  body: z.object({
    statement: z.string().min(1),
    /** The new passkey's name and its registration, when the statement adds one. */
    added: z
      .object({
        label: z.string().min(1).max(200),
        clientDataJSON: z.string().min(1),
        authenticatorData: z.string().min(1),
      })
      .optional(),
    proof: PasskeyProofSchema,
  }),
});

// ── Account windows (account.write) ────────────────────────────────────────

/** Central's question for a checkout's write to an account: its window's answer. */
export const AccountWriteAnswerSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("allow"),
    grantId: z.string(),
    expiresAt: z.string(),
  }),
  z.object({ kind: z.literal("refuse"), message: z.string() }),
]);
export type AccountWriteAnswer = z.infer<typeof AccountWriteAnswerSchema>;

/**
 * Central asks main, before it hands an agent checkout an account's own token
 * for one write: allowed only while the user's `account.write` window for that
 * checkout and provider is open — and then the write is counted and audited
 * here, before the token leaves central. So every live write is logged, and a
 * write nobody named never gets a write-capable token.
 */
export const recordAccountWrite = defineEndpoint({
  route: "POST /api/privileged-access/account-writes",
  body: z.object({
    checkout: z.string().min(1).max(200),
    providerId: z.string().regex(PROVIDER_ID_RE),
    what: z.string().min(1).max(WRITE_WHAT_MAX),
  }),
  response: AccountWriteAnswerSchema,
  internal: { why: "central → main: no browser asks for an account window" },
  agentWrite: "privileged-window",
});

/** One open account window, as the checkout it is for shows it. */
export const AccountWindowSchema = z.object({
  grantId: z.string(),
  providerId: z.string(),
  reason: z.string(),
  expiresAt: z.string(),
  writes: z.number().int(),
});
export type AccountWindow = z.infer<typeof AccountWindowSchema>;

/** At most one waiting or open grant per conversation and kind: a checkout's open windows stay few. */
export const ACCOUNT_WINDOWS_MAX = 20;

export const AccountWindowsSchema = z.object({
  windows: cappedList(AccountWindowSchema, { max: ACCOUNT_WINDOWS_MAX }),
});
export type AccountWindows = z.infer<typeof AccountWindowsSchema>;

/** The open account windows of one checkout (main's answer; read by that checkout's backend). */
export const readAccountWindows = defineEndpoint({
  route: "GET /api/privileged-access/account-windows/:checkout",
  response: AccountWindowsSchema,
});

/**
 * Main tells a checkout's backend that one of its account windows opened,
 * closed or wrote: it reads them again (its banner is live from that).
 */
export const accountWindowsChanged = defineEndpoint({
  route: "POST /api/privileged-access/account-windows/changed",
  internal: { why: "main → an agent checkout's backend: no browser sends it" },
  needsMachine: { feature: "Showing live writes to your real accounts" },
});

/**
 * THIS backend's open account windows — the banner an agent checkout's app
 * shows while live writes to a real account are on. Empty on main (main is
 * the user's own app: no window applies to it).
 */
export const accountWindowsHere = liveValue(
  "privileged-access.account-windows",
  {
    schema: AccountWindowsSchema,
    // Main's records, read across the gateway: a host with no computer (the
    // website's in-browser demo) has no real account to write to and no main
    // to ask — it answers unavailable, which the banner draws as nothing.
    needsMachine: { feature: "Showing live writes to your real accounts" },
  },
);

/** Switch the gate between watch (false) and enforce (true). */
export const setMainWriteEnforce = defineEndpoint({
  route: "POST /api/privileged-access/enforce",
  body: z.object({ enforce: z.boolean() }),
});
