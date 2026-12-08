import type { AuthIdentity } from "./lib";

export interface GetAccessTokenArgs {
  providerId: string;
  accountId?: string;
  scopes?: string[];
  /**
   * The access token the provider just refused (HTTP 401). If the account
   * still holds exactly this one, it is refreshed instead of handed back; if
   * another caller refreshed it already, the newer token is returned. Never
   * a "force refresh" flag: a refusal names the token it refused, so a burst
   * of 401s costs one refresh.
   */
  refused?: string;
  /**
   * The namespace asking (its runtime namespace; a CLI: its checkout's). Only
   * main's gets the account's own token; any other — an agent's worktree, a
   * composition build, a caller naming none — gets what the provider's
   * `checkoutAccess` allows (read-only, or nothing). The caller's own claim: an
   * accident guard against our own code, not authentication (like the secrets
   * store's caller header). `getTokenFromCentral` stamps it.
   */
  caller?: string;
  /**
   * The ONE write this token is asked for, in words (`POST threads.modify
   * 18c…`, at most 300 characters); absent for a read. Main ignores it. For
   * any other caller it is the only way to a write-capable token: central
   * hands that checkout the account's own token only while the user's
   * `account.write` window for it is open (`auth/privileged-access`), and main
   * logs this write first. Without it a checkout gets what `checkoutAccess`
   * allows — so a write a consumer forgot to name is refused by the provider,
   * never made unlogged. Ask once per write.
   */
  write?: string;
}

export interface TokenSuccess {
  ok: true;
  accessToken: string;
  expiresAt: number;
  scopes: string[];
  identity: AuthIdentity;
}

export interface TokenNeedsConsent {
  ok: false;
  needsConsent: true;
  reason: "no-account" | "needs-reconsent" | "missing-scopes";
  missingScopes?: string[];
  /** The provider's diagnosis of the refused refresh behind a needs-reconsent. */
  hint?: string;
}

export interface TokenFailure {
  ok: false;
  needsConsent?: false;
  message: string;
  code?: string;
}

export type TokenResponse = TokenSuccess | TokenNeedsConsent | TokenFailure;
