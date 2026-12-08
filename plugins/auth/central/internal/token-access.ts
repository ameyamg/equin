import { wallNow } from "@plugins/packages/plugins/deadline/core";
import { getProvider, listProviders } from "./registry";
import { getAccount, patchAccount, type StoredAccount } from "./token-store";
import { resolveCredentials } from "./credentials";
import { refreshAccessToken } from "./oauth-flow";
import type { AuthIdentity, AuthProviderDescriptor } from "@plugins/auth/core";
import { AuthNeedsConsentError, missingScopes } from "@plugins/auth/core";
import { createInflight } from "@plugins/packages/plugins/inflight/core";
import { reportRefreshFailure, refreshSucceeded } from "./refresh-report";
import { reportScopesIfLost } from "./scopes-lost-report";
import type { GetAccessTokenArgs, TokenResponse } from "@plugins/auth/core";
import { recordMainDemand } from "./scope-demand";
import {
  checkoutRefusal,
  narrowedScopes,
  narrowedToken,
  ungrantedNarrowScopes,
  type TokenAudience,
} from "./checkout-access";
import { askLiveWrite } from "./live-write";

const REFRESH_LEAD_MS = 60_000;
// One refresh per account at a time: concurrent callers share it. The key is
// released when the refresh settles, inside the shared promise itself, so a
// failed refresh (Google unreachable) rejects only for the callers awaiting it.
// A hand-rolled `void promise.finally(release)` here once re-rejected with the
// refresh's error on a promise nobody owned, taking central down on every
// network blip (report-1794655441-55bxvr).
const inFlightRefreshes = createInflight("auth-token-refresh");

function refreshKey(providerId: string, accountId: string): string {
  return `${providerId}::${accountId}`;
}

async function refreshAccount(
  descriptor: AuthProviderDescriptor,
  accountId: string,
  account: StoredAccount,
): Promise<StoredAccount> {
  return inFlightRefreshes.run(
    refreshKey(descriptor.id, accountId),
    async () => {
      if (!descriptor.oauth || !account.refreshToken) {
        throw new AuthNeedsConsentError({
          providerId: descriptor.id,
          reason: "needs-reconsent",
        });
      }
      try {
        const creds = await resolveCredentials(descriptor);
        const refreshed = await refreshAccessToken({
          oauth: descriptor.oauth,
          clientId: creds.clientId,
          clientSecret: creds.clientSecret,
          refreshToken: account.refreshToken,
        });
        const updated = await patchAccount(descriptor.id, accountId, {
          accessToken: refreshed.accessToken,
          refreshToken: refreshed.refreshToken,
          expiresAt: refreshed.expiresAt,
          scopes: refreshed.scopes ?? account.scopes,
          idToken: refreshed.idToken ?? account.idToken,
          lastRefreshedAt: Date.now(),
          needsReconsent: false,
          lastRefreshError: undefined,
        });
        refreshSucceeded(descriptor.id, accountId);
        if (refreshed.scopes)
          await reportScopesIfLost({
            providerId: descriptor.id,
            providerName: descriptor.name,
            accountId,
            during: "refresh",
            held: account.scopes,
            granted: refreshed.scopes,
          });
        return updated ?? account;
      } catch (err) {
        const status = (err as { status?: number }).status;
        if (status === 400 || status === 401) {
          const at = wallNow("external");
          const hint = descriptor.oauth.diagnoseRefreshFailure?.({
            responseText: (err as { responseText?: string }).responseText ?? "",
            grantAgeMs: at - account.connectedAt,
          });
          await patchAccount(descriptor.id, accountId, {
            needsReconsent: true,
            accessToken: undefined,
            expiresAt: undefined,
            lastRefreshError: {
              message: err instanceof Error ? err.message : String(err),
              at,
              hint,
            },
          });
          await reportRefreshFailure({
            providerId: descriptor.id,
            providerName: descriptor.name,
            accountId,
            kind: "permanent",
            error: err instanceof Error ? err.message : String(err),
            hint,
          });
          throw new AuthNeedsConsentError({
            providerId: descriptor.id,
            reason: "needs-reconsent",
            hint,
          });
        }
        await patchAccount(descriptor.id, accountId, {
          lastRefreshError: {
            message: err instanceof Error ? err.message : String(err),
            at: Date.now(),
          },
        });
        await reportRefreshFailure({
          providerId: descriptor.id,
          providerName: descriptor.name,
          accountId,
          kind: "transient",
          error: err instanceof Error ? err.message : String(err),
        });
        throw err;
      }
    },
  );
}

/**
 * Why the account needs reconsent, dated: every consumer that hits it later
 * (a nightly backup a day after) repeats this, and undated it reads as a
 * fresh refusal rather than the same one still waiting for a reconnect.
 */
function refusalHint(account: StoredAccount): string | undefined {
  const refusal = account.lastRefreshError;
  if (!refusal) return undefined;
  const when = `Refused on ${new Date(refusal.at).toISOString()} and not reconnected since.`;
  return refusal.hint ? `${when} ${refusal.hint}` : when;
}

export type {
  GetAccessTokenArgs,
  TokenResponse,
  TokenSuccess,
  TokenNeedsConsent,
  TokenFailure,
} from "@plugins/auth/core";

/**
 * A non-main checkout's oauth2 token under `read-only-scopes` access: the
 * requested scopes (else the provider's defaults) mapped to their read-only
 * forms, minted by a narrowed refresh that never touches the stored account.
 */
async function checkoutReadOnlyToken(
  descriptor: AuthProviderDescriptor,
  access: Extract<
    AuthProviderDescriptor["checkoutAccess"],
    { kind: "read-only-scopes" }
  >,
  audience: Extract<TokenAudience, { kind: "checkout" }>,
  accountId: string,
  account: StoredAccount,
  args: GetAccessTokenArgs,
): Promise<TokenResponse> {
  const oauth = descriptor.oauth;
  if (!oauth || !account.refreshToken) {
    return checkoutRefusal(
      descriptor,
      audience,
      "the account holds no refresh token to mint a read-only token from",
    );
  }
  const requested =
    args.scopes && args.scopes.length > 0 ? args.scopes : oauth.defaultScopes;
  const narrowed = narrowedScopes(access, requested);
  if (narrowed.kind === "refused")
    return checkoutRefusal(descriptor, audience, narrowed.why);
  const ungranted = ungrantedNarrowScopes(narrowed.scopes, account.scopes);
  if (ungranted.length > 0) {
    return {
      ok: false,
      needsConsent: true,
      reason: "missing-scopes",
      missingScopes: ungranted,
      hint: `An agent worktree gets only a read-only ${descriptor.name} token, and this account has not granted the read-only scope itself yet. Reconnect ${descriptor.name} once (Settings → Accounts) — a connect now asks for the read-only form of every scope too.`,
    };
  }
  return mintNarrowed(
    descriptor,
    oauth,
    audience,
    accountId,
    account,
    narrowed.scopes,
    args,
  );
}

/**
 * A checkout's named write under the user's account window: a token narrowed
 * to exactly the scopes this write asked for (never the grant's whole set —
 * a window on Google for Gmail must not hand Drive), minted only after main
 * said yes, which it says only after counting and auditing the write.
 *
 * Only a provider whose tokens central can narrow and that expire on their
 * own (`read-only-scopes`, an oauth2 account with a refresh token) can open
 * one: a static credential handed out once would outlive the window, and a
 * close could never take it back. Everything central can refuse on its own
 * is refused BEFORE main is asked, so main logs only writes handed a token.
 */
async function checkoutLiveWriteToken(
  descriptor: AuthProviderDescriptor,
  audience: Extract<TokenAudience, { kind: "checkout" }>,
  accountId: string,
  account: StoredAccount,
  args: GetAccessTokenArgs,
  what: string,
): Promise<TokenResponse> {
  const oauth = descriptor.oauth;
  if (
    account.kind !== "oauth2" ||
    descriptor.checkoutAccess.kind !== "read-only-scopes" ||
    !oauth ||
    !account.refreshToken
  ) {
    return checkoutRefusal(
      descriptor,
      audience,
      "live writes open only on an OAuth account whose tokens expire and can be narrowed to one write's scopes; any other credential, once handed out, would outlive the window",
    );
  }
  const scopes = args.scopes ?? [];
  if (scopes.length === 0) {
    return checkoutRefusal(
      descriptor,
      audience,
      "a live write must name the scopes it needs, so its token carries those alone",
    );
  }
  const missing = missingScopes(scopes, account.scopes);
  if (missing.length > 0) {
    return {
      ok: false,
      needsConsent: true,
      reason: "missing-scopes",
      missingScopes: missing,
    };
  }
  const notLiteral = ungrantedNarrowScopes(scopes, account.scopes);
  if (notLiteral.length > 0) {
    return checkoutRefusal(
      descriptor,
      audience,
      `the account's grant does not hold ${notLiteral.join(", ")} as such, so no token narrowed to it can be minted; reconnect ${descriptor.name} once (Settings → Accounts)`,
    );
  }
  const verdict = await askLiveWrite({
    caller: audience.caller,
    providerId: descriptor.id,
    what,
  });
  if (verdict.kind === "refuse")
    return checkoutRefusal(descriptor, audience, verdict.why);
  return mintNarrowed(
    descriptor,
    oauth,
    audience,
    accountId,
    account,
    scopes,
    args,
  );
}

/** One narrowed token for a checkout (see {@link narrowedToken}), as a TokenResponse. */
async function mintNarrowed(
  descriptor: AuthProviderDescriptor,
  oauth: NonNullable<AuthProviderDescriptor["oauth"]>,
  audience: Extract<TokenAudience, { kind: "checkout" }>,
  accountId: string,
  account: StoredAccount,
  scopes: readonly string[],
  args: GetAccessTokenArgs,
): Promise<TokenResponse> {
  const refreshToken = account.refreshToken;
  if (!refreshToken)
    throw new Error(
      "auth: mintNarrowed called for an account with no refresh token",
    );
  try {
    const result = await narrowedToken({
      grantKey: `${descriptor.id}::${accountId}::${account.connectedAt}`,
      scopes,
      refused: args.refused,
      now: Date.now,
      refresh: async (asked) => {
        const creds = await resolveCredentials(descriptor);
        return refreshAccessToken({
          oauth,
          clientId: creds.clientId,
          clientSecret: creds.clientSecret,
          refreshToken,
          scopes: asked,
        });
      },
    });
    if (!result.ok) return checkoutRefusal(descriptor, audience, result.why);
    return {
      ok: true,
      accessToken: result.token.accessToken,
      expiresAt: result.token.expiresAt,
      scopes: result.token.scopes,
      identity: account.identity,
    };
  } catch (err) {
    // A narrowed refresh's refusal says nothing about the grant main uses: the
    // account is left as it is (no reconsent mark, no refresh report).
    return {
      ok: false,
      message: `${descriptor.name}: a narrowed token for ${audience.caller ?? "this checkout"} could not be minted: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * Token resolver. Returns a structured TokenResponse. `audience` is who it is
 * for: main gets the account's own token, any other checkout what the
 * provider's `checkoutAccess` allows.
 */
export async function getAccessTokenInternal(
  args: GetAccessTokenArgs,
  asked: TokenAudience,
): Promise<TokenResponse> {
  const accountId = args.accountId ?? "primary";
  let descriptor: AuthProviderDescriptor;
  try {
    descriptor = getProvider(args.providerId);
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
      code: "unknown-provider",
    };
  }

  const account = getAccount(args.providerId, accountId);
  if (!account) {
    return {
      ok: false,
      needsConsent: true,
      reason: "no-account",
    };
  }
  if (account.needsReconsent) {
    return {
      ok: false,
      needsConsent: true,
      reason: "needs-reconsent",
      hint: refusalHint(account),
    };
  }

  // A checkout's named write asks main whether the user's account window for
  // this checkout is open; only then is it handed a write-capable token.
  if (asked.kind === "checkout" && args.write !== undefined)
    return checkoutLiveWriteToken(
      descriptor,
      asked,
      accountId,
      account,
      args,
      args.write,
    );
  const audience = asked;

  switch (account.kind) {
    // A static credential: an API key stored as pasted, or the long-lived token
    // a password sign-in traded for. Neither expires nor carries scopes.
    case "apikey":
    case "password":
      if (
        audience.kind === "checkout" &&
        descriptor.checkoutAccess.kind !== "cannot-write"
      ) {
        return checkoutRefusal(
          descriptor,
          audience,
          descriptor.checkoutAccess.kind === "refused"
            ? descriptor.checkoutAccess.why
            : "its checkout access is read-only scopes, which a static credential cannot be narrowed to",
        );
      }
      if (!account.apiKey) {
        return {
          ok: false,
          needsConsent: true,
          reason: "no-account",
        };
      }
      return {
        ok: true,
        accessToken: account.apiKey,
        expiresAt: Number.MAX_SAFE_INTEGER,
        scopes: [],
        identity: account.identity,
      };
    case "oauth2":
      break;
    default: {
      const unknownKind: never = account.kind;
      throw new Error(
        `auth: account "${args.providerId}/${accountId}" has unknown kind "${String(unknownKind)}"`,
      );
    }
  }

  // Before the grant check: a worktree is judged by the read-only scopes it
  // would get, never by the write scopes it asked for and will not receive.
  if (audience.kind === "checkout") {
    const access = descriptor.checkoutAccess;
    switch (access.kind) {
      case "refused":
        return checkoutRefusal(descriptor, audience, access.why);
      case "read-only-scopes":
        return checkoutReadOnlyToken(
          descriptor,
          access,
          audience,
          accountId,
          account,
          args,
        );
      case "cannot-write":
        break;
      default: {
        const unknown: never = access;
        throw new Error(
          `auth: unknown checkout access ${JSON.stringify(unknown)}`,
        );
      }
    }
  }

  if (args.scopes && args.scopes.length > 0) {
    // Main's own demand only: a checkout's live write is not main asking.
    if (asked.kind === "main") recordMainDemand(descriptor.id, args.scopes);
    const missing = missingScopes(args.scopes, account.scopes);
    if (missing.length > 0) {
      return {
        ok: false,
        needsConsent: true,
        reason: "missing-scopes",
        missingScopes: missing,
      };
    }
  }

  const expiresAt = account.expiresAt ?? 0;
  const refused =
    args.refused !== undefined && args.refused === account.accessToken;
  if (
    account.accessToken &&
    !refused &&
    expiresAt > Date.now() + REFRESH_LEAD_MS
  ) {
    return {
      ok: true,
      accessToken: account.accessToken,
      expiresAt,
      scopes: account.scopes ?? [],
      identity: account.identity,
    };
  }

  // Need a refresh.
  try {
    const refreshed = await refreshAccount(descriptor, accountId, account);
    if (!refreshed.accessToken || !refreshed.expiresAt) {
      return {
        ok: false,
        needsConsent: true,
        reason: "needs-reconsent",
      };
    }
    return {
      ok: true,
      accessToken: refreshed.accessToken,
      expiresAt: refreshed.expiresAt,
      scopes: refreshed.scopes ?? [],
      identity: refreshed.identity,
    };
  } catch (err) {
    if (err instanceof AuthNeedsConsentError) {
      return {
        ok: false,
        needsConsent: true,
        reason: err.reason,
        missingScopes: err.missingScopes,
        hint: err.hint,
      };
    }
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Public consumer API. Throws AuthNeedsConsentError or generic Error for
 * non-consent failures. In-process callers (other central plugins) await this
 * and use the returned access token to make their own provider requests.
 */
export async function getAccessToken(args: GetAccessTokenArgs): Promise<{
  accessToken: string;
  expiresAt: number;
  scopes: string[];
  identity: AuthIdentity;
}> {
  // Central's own plugins are the user's: main's audience.
  const result = await getAccessTokenInternal(args, { kind: "main" });

  if (result.ok) {
    return {
      accessToken: result.accessToken,
      expiresAt: result.expiresAt,
      scopes: result.scopes,
      identity: result.identity,
    };
  }
  if (result.needsConsent) {
    throw new AuthNeedsConsentError({
      providerId: args.providerId,
      reason: result.reason,
      missingScopes: result.missingScopes,
      hint: result.hint,
    });
  }
  throw new Error(result.message);
}

export async function getAccountIdentity(
  providerId: string,
  accountId = "primary",
): Promise<AuthIdentity | undefined> {
  const account = getAccount(providerId, accountId);
  return account?.identity;
}

export { listProviders };
