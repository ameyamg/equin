import {
  isKnownMainOnlySecretNamespace,
  type SecretScope,
  type SecretWorktreeAccess,
} from "@plugins/infra/plugins/secrets/core";

/**
 * The instance-scoped namespaces that existed when scopes were introduced. A
 * backend built before then (a worktree not yet rebased, talking to main's
 * central) sends no `scope`; its request is resolved from this record, so its
 * writes to these namespaces are refused like any unidentified instance write
 * (it sends no caller header either) — never let through as `machine`.
 *
 * Closed on purpose: a namespace declared after scopes existed is always sent
 * with its scope, so nothing is ever added here.
 */
const PRE_SCOPE_INSTANCE_NAMESPACES: ReadonlySet<string> = new Set([
  "deploy-secrets",
  "deploy-ssh",
  "deploy-secret-grants",
]);

/** A request that names a known instance namespace with another scope. */
export class ScopeMismatchError extends Error {
  override readonly name = "ScopeMismatchError";
}

export function resolveScope(
  namespace: string,
  sent: SecretScope | undefined,
): SecretScope {
  const preScopeInstance = PRE_SCOPE_INSTANCE_NAMESPACES.has(namespace);
  // A request claiming `machine` for one of these would write main's base
  // from anywhere: the record is authoritative, so the claim is refused.
  if (sent === "machine" && preScopeInstance) {
    throw new ScopeMismatchError(
      `secrets namespace "${namespace}" is instance-scoped; a request sent it as "machine".`,
    );
  }
  if (sent !== undefined) return sent;
  return preScopeInstance ? "instance" : "machine";
}

/**
 * The namespaces declared `readable` when worktree access was introduced. A
 * process built before then sends no `worktrees`: these keep working for it
 * (an agent process started from main's previous build reads its Claude
 * account's key; an older checkout's `./equin box` its inspect key), and every
 * other namespace is handed out `main-only` — fail closed.
 *
 * Closed on purpose, like the scope record above: a namespace declared later is
 * always sent with its access, so nothing is ever added here.
 */
const PRE_DECLARATION_READABLE: ReadonlyMap<string, string> = new Map([
  ["claude-accounts", "the added Claude accounts' API keys"],
  ["deploy-inspect", "each server's inspect key"],
]);

/** A request that claims `readable` for a namespace central knows is main-only. */
export class WorktreeAccessMismatchError extends Error {
  override readonly name = "WorktreeAccessMismatchError";
}

export function resolveWorktreeAccess(
  namespace: string,
  sent: SecretWorktreeAccess | undefined,
): SecretWorktreeAccess | { kind: "undeclared" } {
  if (sent?.kind === "readable" && isKnownMainOnlySecretNamespace(namespace)) {
    throw new WorktreeAccessMismatchError(
      `secrets namespace "${namespace}" is main-only; a request sent it as "readable". Its declaration is main's: change it on main, never in a checkout to get past a refusal.`,
    );
  }
  if (sent !== undefined) return sent;
  const why = PRE_DECLARATION_READABLE.get(namespace);
  return why === undefined ? { kind: "undeclared" } : { kind: "readable", why };
}
