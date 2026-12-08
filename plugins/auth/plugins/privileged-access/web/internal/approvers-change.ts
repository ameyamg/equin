import {
  canonicalJson,
  statementTime,
  type ApproversChangeStatement,
} from "../../core";
import { pageSite } from "./webauthn";

/** How long an approvers.change statement stays valid once signed. */
const CHANGE_TTL_MS = 5 * 60_000;

/** The canonical approvers.change statement for `scope`, issued now with a fresh nonce. */
export function approversChangeStatement(
  reason: string,
  scope: ApproversChangeStatement["scope"],
): string {
  const now = new Date();
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  const statement: ApproversChangeStatement = {
    v: 1,
    kind: "approvers.change",
    uses: "once",
    grantId: `nonce-${nonce}`,
    issuedAt: statementTime(now),
    expiresAt: statementTime(new Date(now.getTime() + CHANGE_TTL_MS)),
    ...pageSite(),
    reason,
    scope,
  };
  return canonicalJson(statement);
}
