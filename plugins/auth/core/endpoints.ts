import { z } from "zod";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import {
  AUTH_NEEDS_MACHINE,
  AuthIdentitySchema,
  AuthStateValueSchema,
  DisabledServiceSchema,
} from "./resources";

export const DisconnectBodySchema = z.object({
  accountId: z.string().optional(),
});
export type DisconnectBody = z.infer<typeof DisconnectBodySchema>;

// Discriminated union mirroring TokenResponse (token-types.ts) on the wire.
const TokenResponseSchema = z.union([
  z.object({
    ok: z.literal(true),
    accessToken: z.string(),
    expiresAt: z.number(),
    scopes: z.array(z.string()),
    identity: AuthIdentitySchema,
  }),
  z.object({
    ok: z.literal(false),
    needsConsent: z.literal(true),
    reason: z.enum(["no-account", "needs-reconsent", "missing-scopes"]),
    missingScopes: z.array(z.string()).optional(),
    hint: z.string().optional(),
  }),
  z.object({
    ok: z.literal(false),
    needsConsent: z.literal(false).optional(),
    message: z.string(),
    code: z.string().optional(),
  }),
]);

export const SetApiKeyBodySchema = z.object({
  apiKey: z.string(),
});
export type SetApiKeyBody = z.infer<typeof SetApiKeyBodySchema>;

// The password crosses browser → gateway → central once, in this body. Central
// trades it for the provider's token and drops it — never stored, never logged.
export const SignInBodySchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});
export type SignInBody = z.infer<typeof SignInBodySchema>;

export const GetTokenBodySchema = z.object({
  providerId: z.string(),
  accountId: z.string().optional(),
  scopes: z.array(z.string()).optional(),
  refused: z.string().optional(),
  // Absent from a backend built before it existed: read as not main.
  caller: z.string().optional(),
  // The one write this token is for (GetAccessTokenArgs.write).
  write: z.string().min(1).max(300).optional(),
});
export type GetTokenBody = z.infer<typeof GetTokenBodySchema>;

// OAuth start/callback return HTML/redirects — raw handlers
// (`rawEndpointHandler`), not implement(), so the declaration (the callback's
// `access`) still rides on the handler.

/** Owner-only: the popup opens it at the page's own origin (same-origin). */
export const oauthStart = defineEndpoint({
  route: "GET /api/auth/start/:provider",
  // Read off the URL by the raw handler: the namespace asking, the origin the
  // result is posted back to, and the scopes to request (comma-separated).
  query: z.object({
    worktree: z.string(),
    origin: z.string(),
    scopes: z.string().optional(),
  }),
  needsMachine: AUTH_NEEDS_MACHINE,
});

/**
 * Public: the provider redirects the popup here — a cross-site navigation,
 * so the gateway's verdict is anonymous. It acts only on a `state` nonce that
 * an owner request to {@link oauthStart} minted (and consumes it once).
 */
export const oauthCallback = defineEndpoint({
  route: "GET /api/auth/callback/:provider",
  access: {
    public: "authenticated by the OAuth state nonce an owner request minted",
  },
});

export const disconnect = defineEndpoint({
  route: "POST /api/auth/disconnect/:provider",
  body: DisconnectBodySchema,
  needsMachine: AUTH_NEEDS_MACHINE,
});

export const setApiKey = defineEndpoint({
  route: "POST /api/auth/api-key/:provider",
  body: SetApiKeyBodySchema,
  response: z.object({ ok: z.literal(true), identity: AuthIdentitySchema }),
  needsMachine: AUTH_NEEDS_MACHINE,
});

export const signIn = defineEndpoint({
  route: "POST /api/auth/sign-in/:provider",
  body: SignInBodySchema,
  response: z.object({ ok: z.literal(true), identity: AuthIdentitySchema }),
  needsMachine: AUTH_NEEDS_MACHINE,
});

export const getAuthState = defineEndpoint({
  route: "GET /api/auth/state",
  response: AuthStateValueSchema,
});

export const getToken = defineEndpoint({
  route: "POST /api/auth/token",
  internal: {
    why: "server to central token fetch, never called from the browser",
  },
  body: GetTokenBodySchema,
  response: TokenResponseSchema,
});

export const ScopesGrantedBodySchema = z.object({
  providerId: z.string().min(1),
  scopes: z.array(z.string()),
});
export type ScopesGrantedBody = z.infer<typeof ScopesGrantedBodySchema>;

/**
 * A connect from this tab succeeded: the tab's OWN server (never central —
 * the route is not in central's gateway manifest) emits `auth.scopesGranted`,
 * so the consumers waiting on a scope run now instead of on their schedule.
 */
export const scopesGranted = defineEndpoint({
  route: "POST /api/auth/scopes-granted",
  body: ScopesGrantedBodySchema,
});

export const ServiceStateBodySchema = z.object({
  providerId: z.string().min(1),
  service: z.string().min(1),
  /** Found off (what and where to turn it on), or answered again (null). */
  disabled: DisabledServiceSchema.omit({ service: true, at: true }).nullable(),
});
export type ServiceStateBody = z.infer<typeof ServiceStateBodySchema>;

/**
 * A server found one of a provider's APIs turned off (or answering again):
 * central records it on the account, so the Accounts health row shows the
 * setup with its link. Answers whether the record changed.
 */
export const serviceState = defineEndpoint({
  route: "POST /api/auth/service-state",
  internal: {
    why: "server to central report of a provider API found off or answering, never called from the browser",
  },
  body: ServiceStateBodySchema,
  response: z.object({ changed: z.boolean() }),
});

export const ServiceEnabledBodySchema = z.object({
  providerId: z.string().min(1),
  service: z.string().min(1),
});
export type ServiceEnabledBody = z.infer<typeof ServiceEnabledBodySchema>;

/**
 * The user says they turned a disabled API on (the Accounts row's Check
 * again): the tab's OWN server emits `auth.serviceEnabled`, so the consumers
 * that found it off run now instead of on their schedule. Their next answer
 * clears the record — or finds it still off.
 */
export const serviceEnabled = defineEndpoint({
  route: "POST /api/auth/service-enabled",
  body: ServiceEnabledBodySchema,
});
