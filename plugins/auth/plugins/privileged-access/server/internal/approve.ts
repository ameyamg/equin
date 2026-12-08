import { and, eq } from "drizzle-orm";
import type { DbExecutor } from "@plugins/database/server";
import {
  canonicalJson,
  grantForStatement,
  windowStatement,
  WindowStatementSchema,
  privilegedGrantIdKind,
  type ApproveGrantBody,
  type PrivilegedGrantId,
} from "../../core";
import { audit } from "./audit";
import {
  closeGrant,
  mintToken,
  readGrant,
  tokenHash,
  type GrantRecord,
} from "./grants";
import { _privilegedApprovers, _privilegedGrants } from "./tables";
import { verifyAssertion, WebAuthnError } from "./webauthn";

/** How far a statement's issuedAt may sit from the server's clock. */
export const STATEMENT_CLOCK_SKEW_MS = 5 * 60_000;

/** A refusal the user is shown (409 / 400 by the handler), never a crash. */
export class ApprovalRefused extends Error {}

/** What approving needs outside the record. */
export interface ApprovePorts {
  /** Schedule the window's close at `expiresAt` (the expiry job). */
  scheduleExpiry(grant: GrantRecord, expiresAt: Date): Promise<void>;
  /**
   * Tell the grant's agent its window is open (an event turn into the
   * conversation that asked): a `main.write` window with its token, a
   * `box.window` with how to use it, an `account.write` that it is open
   * (central asks main per write: nothing to hand). `not-delivered` when it
   * cannot be reached (its session ended, its task moved on).
   */
  deliver(
    grant: GrantRecord,
    opened: OpenedWindow,
  ): Promise<
    { kind: "delivered" } | { kind: "not-delivered"; message: string }
  >;
}

/** What the agent is handed when its window opens. */
export type OpenedWindow =
  | { kind: "main.write"; token: string; expiresAt: Date }
  | { kind: "box.window"; expiresAt: Date }
  | { kind: "account.write"; expiresAt: Date };

/** Parse a statement as sent, and refuse one that is not in its canonical spelling. */
export function parseCanonical(statement: string): unknown {
  let parsed: unknown;
  try {
    parsed = JSON.parse(statement);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    throw new ApprovalRefused("The statement is not JSON.");
  }
  return parsed;
}

/**
 * Check that `statement` is exactly the one opening `grant` now on `site`:
 * every field the browser filled is the grant's (its kind's scope included),
 * its time is now (±5 min), its window the grant's length, and it is spelled
 * canonically.
 */
export function checkGrantStatement(
  grant: GrantRecord,
  statement: string,
  site: { origin: string; rpId: string },
  now: Date,
): Date {
  const parsed = WindowStatementSchema.safeParse(parseCanonical(statement));
  if (!parsed.success)
    throw new ApprovalRefused(
      `The statement is not a ${grant.kind} statement: ${parsed.error.message}`,
    );
  const s = parsed.data;
  if (canonicalJson(s) !== statement)
    throw new ApprovalRefused(
      "The statement is not in its canonical spelling.",
    );
  if (s.kind !== grant.kind)
    throw new ApprovalRefused(
      `The statement opens a ${s.kind} window; this request is for ${grant.kind}.`,
    );
  if (s.origin !== site.origin || s.rpId !== site.rpId)
    throw new ApprovalRefused(
      `Approve from ${site.origin}: this page is ${s.origin}, and main's passkeys live on ${site.rpId}.`,
    );
  const issuedAt = new Date(s.issuedAt);
  if (Math.abs(issuedAt.getTime() - now.getTime()) > STATEMENT_CLOCK_SKEW_MS)
    throw new ApprovalRefused(
      "The statement's time is not now: check this computer's clock.",
    );
  const expected = windowStatement(grantForStatement(grant), issuedAt, site);
  if (canonicalJson(expected) !== statement)
    throw new ApprovalRefused(
      "The statement does not match this request (its reason, agent, scope or length changed?).",
    );
  // Never longer than approved from the server's own clock: the browser's
  // `issuedAt` may run up to the skew ahead of it.
  return new Date(
    Math.min(
      new Date(expected.expiresAt).getTime(),
      now.getTime() + grant.minutes * 60_000,
    ),
  );
}

/** How many approver passkeys exist. A click approves only while there are none. */
async function approverCount(exec: DbExecutor): Promise<number> {
  const rows = await exec
    .select({ id: _privilegedApprovers.credentialId })
    .from(_privilegedApprovers)
    .limit(1);
  return rows.length;
}

/**
 * Verify a passkey proof of `statement` by an approver allowed to sign it,
 * and stamp its last use. Throws {@link ApprovalRefused} naming what failed.
 */
export async function verifyApproverProof(
  exec: DbExecutor,
  statement: string,
  proof: {
    credentialId: string;
    clientDataJSON: string;
    authenticatorData: string;
    signature: string;
  },
  site: { origin: string; rpId: string },
  roles: readonly ("primary" | "recovery")[],
  now: Date,
): Promise<{ credentialId: string; label: string }> {
  const [approver] = await exec
    .select()
    .from(_privilegedApprovers)
    .where(eq(_privilegedApprovers.credentialId, proof.credentialId))
    .limit(1);
  if (approver === undefined)
    throw new ApprovalRefused("This passkey is not one of main's approvers.");
  if (!roles.includes(approver.role))
    throw new ApprovalRefused(
      `The passkey "${approver.label}" is a ${approver.role} passkey: it cannot sign this.`,
    );
  if (approver.rpId !== site.rpId)
    throw new ApprovalRefused(
      `The passkey "${approver.label}" was made for ${approver.rpId}, not ${site.rpId}.`,
    );
  try {
    await verifyAssertion({
      statement,
      publicKey: approver.publicKey,
      origin: site.origin,
      rpId: site.rpId,
      clientDataJSON: proof.clientDataJSON,
      authenticatorData: proof.authenticatorData,
      signature: proof.signature,
    });
  } catch (err) {
    if (err instanceof WebAuthnError) throw new ApprovalRefused(err.message);
    throw err;
  }
  await exec
    .update(_privilegedApprovers)
    .set({ lastUsedAt: now })
    .where(eq(_privilegedApprovers.credentialId, approver.credentialId));
  return { credentialId: approver.credentialId, label: approver.label };
}

export type ApproveOutcome =
  | { kind: "opened"; expiresAt: string }
  | { kind: "not-delivered"; message: string };

/**
 * The user's Approve: check the statement and its proof, open the window
 * (a main.write one's token: only its hash is stored), and tell the agent. A
 * window the agent cannot be told of is closed again at once.
 */
export async function approveGrant(
  exec: DbExecutor,
  grantId: string,
  body: ApproveGrantBody,
  site: { origin: string; rpId: string },
  now: Date,
  ports: ApprovePorts,
): Promise<ApproveOutcome> {
  const grant = await readGrant(exec, grantId);
  if (grant === null) throw new ApprovalRefused(`No request ${grantId}.`);
  if (grant.state !== "requested")
    throw new ApprovalRefused(`This request is already ${grant.state}.`);
  const expiresAt = checkGrantStatement(grant, body.statement, site, now);
  let approver: { credentialId: string; label: string } | null = null;
  // The box verifies a box window's signature itself: a click signs nothing
  // (D11: a box window always needs a passkey, whatever main's own gate allows).
  if (grant.kind === "box.window" && body.proof.kind !== "passkey")
    throw new ApprovalRefused(
      "A box window opens only with a passkey's signature (Touch ID or the Mac password): the box checks it itself.",
    );
  // Live writes to a real account (D16 B: "the user approves with Touch ID"):
  // never a click either.
  if (grant.kind === "account.write" && body.proof.kind !== "passkey")
    throw new ApprovalRefused(
      "Live writes to a real account open only with a passkey's signature (Touch ID or the Mac password).",
    );
  if (body.proof.kind === "passkey") {
    approver = await verifyApproverProof(
      exec,
      body.statement,
      body.proof,
      site,
      ["primary"],
      now,
    );
  } else if ((await approverCount(exec)) > 0) {
    throw new ApprovalRefused(
      "Main has an approver passkey: approve with it, not a click.",
    );
  }
  // Only a main.write window carries a token: a box checks the signature
  // itself, and central asks main about an account window by its checkout.
  const token = grant.kind === "main.write" ? mintToken() : null;
  const [opened] = await exec
    .update(_privilegedGrants)
    .set({
      state: "open",
      decidedAt: now,
      expiresAt,
      approval: body.proof.kind,
      approverCredentialId: approver?.credentialId ?? null,
      statement: body.statement,
      tokenSha256: token === null ? null : tokenHash(token),
      // What the box verifies (box-access's window-gate), and an account
      // window's record of its signature: the assertion as signed.
      assertion:
        grant.kind !== "main.write" && body.proof.kind === "passkey"
          ? JSON.stringify({
              credentialId: body.proof.credentialId,
              clientDataJSON: body.proof.clientDataJSON,
              authenticatorData: body.proof.authenticatorData,
              signature: body.proof.signature,
            })
          : null,
    })
    .where(
      and(
        eq(_privilegedGrants.id, privilegedGrantIdKind.key(grantId)),
        eq(_privilegedGrants.state, "requested"),
      ),
    )
    .returning();
  if (opened === undefined)
    throw new ApprovalRefused("This request was answered meanwhile.");
  await audit(
    exec,
    "grant.approved",
    approver === null
      ? `approved by a click (no passkey yet) until ${expiresAt.toISOString()}`
      : `approved with the passkey "${approver.label}" until ${expiresAt.toISOString()}`,
    { grantId: opened.id as PrivilegedGrantId, at: now },
  );
  // Its end is scheduled before anything can fail, so an open window always
  // has its expiry; a delivery that throws closes it before the error goes on.
  await ports.scheduleExpiry(opened, expiresAt);
  let delivery: Awaited<ReturnType<ApprovePorts["deliver"]>>;
  try {
    delivery = await ports.deliver(
      opened,
      token !== null
        ? { kind: "main.write", token, expiresAt }
        : grant.kind === "box.window"
          ? { kind: "box.window", expiresAt }
          : { kind: "account.write", expiresAt },
    );
  } catch (err) {
    await closeGrant(exec, opened.id, "not-delivered", new Date());
    throw err;
  }
  if (delivery.kind === "not-delivered") {
    await closeGrant(exec, opened.id, "not-delivered", new Date());
    return delivery;
  }
  return { kind: "opened", expiresAt: expiresAt.toISOString() };
}

/** The user's Deny. Null when it was not waiting any more. */
export async function denyGrant(
  exec: DbExecutor,
  grantId: string,
  note: string | undefined,
  now: Date,
): Promise<GrantRecord | null> {
  if (!privilegedGrantIdKind.is(grantId)) return null;
  const trimmed = note?.trim();
  const [denied] = await exec
    .update(_privilegedGrants)
    .set({
      state: "denied",
      decidedAt: now,
      denyNote: trimmed === "" ? null : (trimmed ?? null),
    })
    .where(
      and(
        eq(_privilegedGrants.id, privilegedGrantIdKind.key(grantId)),
        eq(_privilegedGrants.state, "requested"),
      ),
    )
    .returning();
  if (denied === undefined) return null;
  await audit(exec, "grant.denied", trimmed ? `denied: ${trimmed}` : "denied", {
    grantId: denied.id as PrivilegedGrantId,
    at: now,
  });
  return denied;
}
