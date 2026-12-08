import { and, asc, desc, eq, gt, ne, sql } from "drizzle-orm";
import type { DbExecutor } from "@plugins/database/server";
import {
  APPROVERS_CHANGE_TTL_MS,
  APPROVERS_MAX,
  ApproversChangeStatementSchema,
  canonicalJson,
  statementTime,
  type PasskeyProof,
} from "../../core";
import {
  ApprovalRefused,
  parseCanonical,
  STATEMENT_CLOCK_SKEW_MS,
  verifyApproverProof,
} from "./approve";
import { audit } from "./audit";
import {
  _privilegedApproverChanges,
  _privilegedApprovers,
  _privilegedAudit,
} from "./tables";
import { approversChanged } from "./tables-events";
import { verifyRegistration, WebAuthnError } from "./webauthn";

/**
 * Serialize every change of the approver set (the caller's transaction holds
 * the lock): two first Approves at once would otherwise both see none and
 * both trust their passkey, and two removals could each leave the other's
 * last primary.
 */
async function lockApprovers(exec: DbExecutor): Promise<void> {
  await exec.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext('privileged-access.approvers'))`,
  );
}

/**
 * The FIRST approver: a passkey made in the user's browser while main has
 * none (the first Approve). Trusted on first use — see the plugin's
 * CLAUDE.md. Every later change is {@link changeApprovers}, signed by one
 * that exists.
 */
export async function bootstrapApprover(
  exec: DbExecutor,
  body: {
    credentialId: string;
    publicKey: string;
    clientDataJSON: string;
    authenticatorData: string;
    label: string;
  },
  site: { origin: string; rpId: string },
  now: Date,
): Promise<void> {
  await lockApprovers(exec);
  const existing = await exec
    .select({ id: _privilegedApprovers.credentialId })
    .from(_privilegedApprovers)
    .limit(1);
  if (existing.length > 0)
    throw new ApprovalRefused(
      "Main already has an approver passkey: a new one is added with an existing one's signature.",
    );
  try {
    await verifyRegistration({ ...body, ...site });
  } catch (err) {
    if (err instanceof WebAuthnError) throw new ApprovalRefused(err.message);
    throw err;
  }
  await exec.insert(_privilegedApprovers).values({
    credentialId: body.credentialId,
    publicKey: body.publicKey,
    role: "primary",
    rpId: site.rpId,
    label: body.label,
    addedAt: now,
  });
  await audit(
    exec,
    "approver.added",
    `first passkey "${body.label}" (approves) on ${site.rpId}`,
    { at: now },
  );
}

/**
 * Add or remove an approver, under an `approvers.change` statement signed by
 * an existing one (primary or recovery). The statement's `grantId` is a nonce,
 * refused once seen. The last primary passkey cannot be removed: nothing
 * could approve a window any more.
 */
export async function changeApprovers(
  exec: DbExecutor,
  body: {
    statement: string;
    added?: {
      label: string;
      clientDataJSON: string;
      authenticatorData: string;
    };
    proof: PasskeyProof;
  },
  site: { origin: string; rpId: string },
  now: Date,
): Promise<void> {
  await lockApprovers(exec);
  const parsed = ApproversChangeStatementSchema.safeParse(
    parseCanonical(body.statement),
  );
  if (!parsed.success)
    throw new ApprovalRefused(
      `The statement is not an approvers.change: ${parsed.error.message}`,
    );
  const s = parsed.data;
  if (canonicalJson(s) !== body.statement)
    throw new ApprovalRefused(
      "The statement is not in its canonical spelling.",
    );
  if (s.origin !== site.origin || s.rpId !== site.rpId)
    throw new ApprovalRefused(`Change approvers from ${site.origin}.`);
  const issuedAt = new Date(s.issuedAt);
  if (Math.abs(issuedAt.getTime() - now.getTime()) > STATEMENT_CLOCK_SKEW_MS)
    throw new ApprovalRefused(
      "The statement's time is not now: check this computer's clock.",
    );
  const expiresAt = new Date(s.expiresAt);
  if (expiresAt.getTime() <= now.getTime())
    throw new ApprovalRefused("The statement has expired.");
  // Each box applies it too, until it expires, and refuses a longer one.
  if (expiresAt.getTime() - issuedAt.getTime() > APPROVERS_CHANGE_TTL_MS)
    throw new ApprovalRefused(
      `The statement is valid longer than ${APPROVERS_CHANGE_TTL_MS / 60_000} min.`,
    );
  // Each box applies changes in issue order and refuses one issued before the
  // last it applied: main must never apply them in another order.
  const [newest] = await exec
    .select({ issuedAt: _privilegedApproverChanges.issuedAt })
    .from(_privilegedApproverChanges)
    .orderBy(desc(_privilegedApproverChanges.issuedAt))
    .limit(1);
  if (newest !== undefined && issuedAt.getTime() < newest.issuedAt.getTime())
    throw new ApprovalRefused(
      `A later approver change (signed ${statementTime(newest.issuedAt)}) is already applied: check this computer's clock, then sign this one again.`,
    );
  const [seen] = await exec
    .select({ id: _privilegedAudit.id })
    .from(_privilegedAudit)
    .where(eq(_privilegedAudit.nonce, s.grantId))
    .limit(1);
  if (seen !== undefined)
    throw new ApprovalRefused("This statement was already used.");
  const signer = await verifyApproverProof(
    exec,
    body.statement,
    body.proof,
    site,
    ["primary", "recovery"],
    now,
  );
  const { add, remove } = s.scope;
  if (remove !== undefined) {
    const [target] = await exec
      .select()
      .from(_privilegedApprovers)
      .where(eq(_privilegedApprovers.credentialId, remove))
      .limit(1);
    if (target === undefined)
      throw new ApprovalRefused("No such approver passkey.");
    if (target.role === "primary" && add?.role !== "primary") {
      const others = await exec
        .select({ id: _privilegedApprovers.credentialId })
        .from(_privilegedApprovers)
        .where(
          and(
            eq(_privilegedApprovers.role, "primary"),
            ne(_privilegedApprovers.credentialId, remove),
          ),
        )
        .limit(1);
      if (others.length === 0)
        throw new ApprovalRefused(
          "This is main's last approving passkey: add another before removing it.",
        );
    }
    await exec
      .delete(_privilegedApprovers)
      .where(eq(_privilegedApprovers.credentialId, remove));
    await audit(
      exec,
      "approver.removed",
      `passkey "${target.label}" removed, signed by "${signer.label}"`,
      {
        at: now,
        nonce: add === undefined ? s.grantId : undefined,
      },
    );
  }
  if (add !== undefined) {
    const label = body.added?.label.trim();
    if (body.added === undefined || label === undefined || label === "")
      throw new ApprovalRefused(
        "Name the new passkey, and send its registration.",
      );
    const held = await exec
      .select({ id: _privilegedApprovers.credentialId })
      .from(_privilegedApprovers);
    // Removed above when the same statement removes it (a role change).
    if (held.some((h) => h.id === add.credentialId))
      throw new ApprovalRefused("This passkey is already an approver.");
    if (held.length >= APPROVERS_MAX && remove === undefined)
      throw new ApprovalRefused(
        `Main holds ${APPROVERS_MAX} approver passkeys, the most it keeps: remove one first.`,
      );
    try {
      await verifyRegistration({
        publicKey: add.publicKey,
        clientDataJSON: body.added.clientDataJSON,
        authenticatorData: body.added.authenticatorData,
        ...site,
      });
    } catch (err) {
      if (err instanceof WebAuthnError) throw new ApprovalRefused(err.message);
      throw err;
    }
    await exec.insert(_privilegedApprovers).values({
      credentialId: add.credentialId,
      publicKey: add.publicKey,
      role: add.role,
      rpId: site.rpId,
      label,
      addedAt: now,
    });
    await audit(
      exec,
      "approver.added",
      `passkey "${label}" (${add.role}) added, signed by "${signer.label}"`,
      {
        at: now,
        nonce: s.grantId,
      },
    );
  }
  // As signed, for each deployed box to verify and apply itself.
  await exec.insert(_privilegedApproverChanges).values({
    nonce: s.grantId,
    statement: body.statement,
    credentialId: body.proof.credentialId,
    clientDataJSON: body.proof.clientDataJSON,
    authenticatorData: body.proof.authenticatorData,
    signature: body.proof.signature,
    issuedAt,
    expiresAt,
    appliedAt: now,
  });
  await approversChanged.emit({ nonce: s.grantId }, { tx: exec });
}

/** An applied approvers.change a box may still take: its signed statement and assertion. */
export interface DeliverableApproverChange {
  nonce: string;
  issuedAt: Date;
  expiresAt: Date;
  auth: {
    statement: string;
    credentialId: string;
    clientDataJSON: string;
    authenticatorData: string;
    signature: string;
  };
}

/**
 * Every applied approvers.change not yet expired at `now`, oldest first (the
 * order a box must apply them in: it refuses one older than the last it
 * applied).
 */
export async function listDeliverableApproverChanges(
  exec: DbExecutor,
  now: Date,
): Promise<DeliverableApproverChange[]> {
  const t = _privilegedApproverChanges;
  const rows = await exec
    .select()
    .from(t)
    .where(gt(t.expiresAt, now))
    .orderBy(asc(t.issuedAt), asc(t.nonce))
    // A handful at most: only the changes made within one
    // APPROVERS_CHANGE_TTL_MS (an hour), each a passkey added or removed.
    .limit(100);
  return rows.map((r) => ({
    nonce: r.nonce,
    issuedAt: r.issuedAt,
    expiresAt: r.expiresAt,
    auth: {
      statement: r.statement,
      credentialId: r.credentialId,
      clientDataJSON: r.clientDataJSON,
      authenticatorData: r.authenticatorData,
      signature: r.signature,
    },
  }));
}

/** Every approver passkey, as a box's approvers file lists them (box-access's converge). */
export async function listApprovers(exec: DbExecutor): Promise<
  {
    role: "primary" | "recovery";
    rpId: string;
    credentialId: string;
    publicKey: string;
    label: string;
  }[]
> {
  return exec
    .select({
      role: _privilegedApprovers.role,
      rpId: _privilegedApprovers.rpId,
      credentialId: _privilegedApprovers.credentialId,
      publicKey: _privilegedApprovers.publicKey,
      label: _privilegedApprovers.label,
    })
    .from(_privilegedApprovers)
    .orderBy(_privilegedApprovers.addedAt)
    .limit(APPROVERS_MAX);
}
