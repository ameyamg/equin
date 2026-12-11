import type { EnvKey } from "@plugins/infra/plugins/launcher/plugins/env-names/core";
/**
 * How a provider's credential is obtained. The closed list both runtimes read:
 * the descriptor type, the state resource's wire schema, and every `switch` on
 * a kind derive from it, so a new kind is a type error wherever it is unhandled.
 */
export const AUTH_PROVIDER_KINDS = ["oauth2", "apikey", "password"] as const;
export type AuthProviderKind = (typeof AUTH_PROVIDER_KINDS)[number];

export interface AuthIdentity {
  accountId: string;
  email?: string;
  displayName?: string;
  avatarUrl?: string;
}

/** Reads one of the app's environment variables by key. */
export interface AuthEnvAccessor {
  get(key: EnvKey): string | undefined;
}

export interface ResolvedCredentials {
  clientId: string;
  clientSecret?: string;
}

export interface ParsedTokenResponse {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  scopes?: string[];
  idToken?: string;
}

export interface OAuth2Config {
  authorizeUrl: string;
  tokenUrl: string;
  defaultScopes: string[];
  scopeSeparator?: string;
  pkce?: boolean;
  buildAuthorizeParams?: (ctx: {
    scopes: string[];
    state: string;
    redirectUri: string;
    codeChallenge?: string;
  }) => Record<string, string>;
  parseTokenResponse?: (raw: unknown) => ParsedTokenResponse;
  fetchIdentity: (accessToken: string) => Promise<AuthIdentity>;
  revoke?: (args: {
    accessToken?: string;
    refreshToken?: string;
  }) => Promise<void>;
  resolveCredentials: (env: AuthEnvAccessor) => Promise<ResolvedCredentials>;
  /**
   * Explains a refused refresh in the provider's own terms, when its shape
   * says why (Google: a Testing-mode app's 7-day refresh-token expiry). The
   * answer rides the account's refresh error and every needs-reconsent
   * answer, so the place the user repairs from tells them how to stop it
   * recurring. Undefined when the failure carries no known cause.
   */
  diagnoseRefreshFailure?: (failure: {
    /** The token endpoint's response body. */
    responseText: string;
    /** How long ago the refused grant was issued (the account's connectedAt). */
    grantAgeMs: number;
  }) => string | undefined;
}

/**
 * A pasted key is accepted only once the provider itself answers with it:
 * `verify` makes a live call (the cheapest the key can make) and throws, in the
 * provider's own words, when it is refused. There is no format check — a
 * provider changes its key shape without notice (2026-12-09: Gemini's auth keys
 * start `AQ.`, not `AIza`, and a pattern refused them all), and only the live
 * call can say whether a key works.
 */
export interface ApiKeyConfig {
  help?: string;
  /** Throws, with the provider's own wording, unless the key works. */
  verify: (apiKey: string) => Promise<AuthIdentity>;
}

/**
 * A provider that trades a username + password for a long-lived token. Central
 * calls `exchange` once, stores ONLY the returned token (as the account's static
 * credential, like an API key), and drops the password — it is never persisted
 * or logged. From then on the account behaves exactly like an api-key account.
 */
export interface PasswordConfig {
  // The dialog's wording (username label, sign-up link) is presentational and
  // lives on the provider's web `Auth.Provider` contribution (`passwordSignIn`)
  // — the browser cannot read a central descriptor.
  /**
   * Throws on a rejected sign-in, with the provider's own wording as the
   * message — it is shown to the user verbatim.
   */
  exchange: (creds: {
    username: string;
    password: string;
  }) => Promise<{ token: string; identity: AuthIdentity }>;
}

/**
 * What a checkout other than main — an agent's worktree, a composition build —
 * may get from this provider. A worktree forks main's database, so its app acts
 * on the user's real accounts; without this it could change them (2026-12-03: a
 * worktree's Mail archived two of the user's real Gmail threads). Required on
 * every descriptor, so a new provider decides it (tsc) — there is no default.
 *
 * - `read-only-scopes` (oauth2 only): each scope a caller may ask for, mapped to
 *   the read-only scope it gets instead — `null` when the scope has no read-only
 *   form (the request is refused). A scope missing from the map is refused too.
 *   Central mints the token by a refresh narrowed to the mapped scopes, and
 *   refuses it unless the provider reports back only those scopes. The
 *   provider must have GRANTED the read-only scope itself: Google refuses a
 *   narrowed refresh to a scope a broader grant merely implies (`invalid_scope`),
 *   so a connect also asks for the read-only form of every scope it asks for.
 * - `cannot-write`: the credential reaches none of the user's own data, so it is
 *   handed out as is. `why` says why that holds.
 * - `refused`: the credential can change the user's data and has no read-only
 *   form; a non-main checkout gets none. `why` names what it could change.
 */
export type CheckoutAccess =
  | {
      kind: "read-only-scopes";
      readOnlyOf: Readonly<Record<string, string | null>>;
    }
  | { kind: "cannot-write"; why: string }
  | { kind: "refused"; why: string };

export interface AuthProviderDescriptor {
  id: string;
  name: string;
  /**
   * The id of the external service (integrations/billing's catalogue) this
   * connection is used for — required, so every account a user connects has
   * a billing answer: what it costs, or why it is free. The
   * `billing:auth-provider-service` check holds it to a declared service.
   */
  externalService: string;
  kind: AuthProviderKind;
  checkoutAccess: CheckoutAccess;
  oauth?: OAuth2Config;
  apiKey?: ApiKeyConfig;
  password?: PasswordConfig;
}

/**
 * The config branch each kind requires. A `Record` over every kind, so a new
 * kind with no branch named here is a type error, not a silently unchecked one.
 */
const CONFIG_FIELD = {
  oauth2: "oauth",
  apikey: "apiKey",
  password: "password",
} as const satisfies Record<AuthProviderKind, keyof AuthProviderDescriptor>;

/**
 * Identity helper. The descriptor is just data — this function is the
 * canonical way for provider plugins to construct one. Validates that the
 * `kind` matches the provided config branch.
 */
export function defineAuthProvider(
  descriptor: AuthProviderDescriptor,
): AuthProviderDescriptor {
  const field = CONFIG_FIELD[descriptor.kind];
  if (!descriptor[field]) {
    throw new Error(
      `defineAuthProvider("${descriptor.id}"): kind="${descriptor.kind}" requires .${field}`,
    );
  }
  if (
    descriptor.checkoutAccess.kind === "read-only-scopes" &&
    descriptor.kind !== "oauth2"
  ) {
    throw new Error(
      `defineAuthProvider("${descriptor.id}"): checkoutAccess "read-only-scopes" needs an oauth2 provider — a ${descriptor.kind} credential has no scopes to narrow`,
    );
  }
  if (!/^[a-z][a-z0-9-]*$/.test(descriptor.id)) {
    throw new Error(
      `defineAuthProvider("${descriptor.id}"): id must match /^[a-z][a-z0-9-]*$/`,
    );
  }
  return descriptor;
}

// ---------------------------------------------------------------------------
// State payload (broadcast to web clients via the auth-state live value).
// MUST NEVER include secret material (accessToken, refreshToken, apiKey).
// ---------------------------------------------------------------------------

export interface AuthAccountState {
  connected: boolean;
  kind: AuthProviderKind;
  credentialsConfigured: boolean;
  identity?: AuthIdentity;
  scopes?: string[];
  needsReconsent?: boolean;
  connectedAt?: number;
  lastRefreshError?: RefreshError;
  /**
   * Scopes this account does not grant (oauth2 only; absent elsewhere): `main`
   * — asked for by main's own token requests since central started (what the
   * app's features actually use, whether or not anything declares it);
   * `checkouts` — the read-only forms an agent's worktree is narrowed to
   * (`checkoutAccess`) that the grant does not hold literally. A Reconnect
   * asks for both. Computed by central for every provider — no consumer names one.
   */
  ungranted?: { main: string[]; checkouts: string[] };
  /**
   * Provider APIs turned off where this account's credentials live (Google:
   * the OAuth client's Cloud project), as a consumer last found them — a
   * setup only the user does. Reported by the server that was refused
   * (auth/server `reportServiceDisabled`), cleared when one is answered again
   * (`reportServiceAnswered`); kept across restarts and reconnects. Absent
   * when none is known off.
   */
  servicesDisabled?: DisabledService[];
}

/** A provider API turned off where the account's credentials live. */
export interface DisabledService {
  /** The provider's id for it: `people.googleapis.com`. */
  service: string;
  /** Its name: "People API". */
  title: string;
  /** The page that turns it on, when the provider gives one. */
  activationUrl: string | null;
  /** The call that found it off, in words: "Mail's contact photos (People API people/me/connections)". */
  what: string;
  /** When it was found off (epoch ms). */
  at: number;
}

/** The last refused refresh of an account, and the provider's diagnosis of it. */
export interface RefreshError {
  message: string;
  at: number;
  hint?: string;
}

export interface AuthStateValue {
  mainOffline?: boolean;
  providers: { [providerId: string]: AuthAccountState };
}
