import { z } from "zod";
import { defineEndpoint } from "@plugins/infra/plugins/endpoints/core";
import {
  SECRET_AGENT_MAX_TTL_MS,
  SECRET_SCOPES,
  SECRET_WORKTREE_ACCESS_KINDS,
  SecretMetadataSchema,
} from "./internal/types";

// Every body names the namespace AND its declared scope (`SecretNamespace`),
// so central decides where a value lives from the declaration, never from a
// per-call choice. The caller's namespace rides in `SECRETS_CALLER_HEADER`.
//
// `scope` is optional on the wire ONLY for a backend built before scopes
// existed (any worktree not yet rebased talks to main's central): central
// resolves an absent scope from its own record of the pre-scope instance
// namespaces (`central/internal/legacy-scope.ts`). Every current caller sends
// it — it is read off the `SecretNamespace` the ref names.
//
// `worktrees` (the namespace's declared worktree access) is optional on the
// wire for the same reason: a backend built before it existed sends none, and
// central then hands a non-main caller nothing of main's (`main-only`).
const SecretNamespaceBodySchema = z.object({
  namespace: z.string(),
  scope: z.enum(SECRET_SCOPES).optional(),
  worktrees: z
    .object({
      kind: z.enum(SECRET_WORKTREE_ACCESS_KINDS),
      why: z.string().max(500),
    })
    .optional(),
});

const SecretRefBodySchema = SecretNamespaceBodySchema.extend({
  key: z.string(),
});

const SecretSetBodySchema = SecretRefBodySchema.extend({
  value: z.string(),
});

export const secretsGet = defineEndpoint({
  route: "POST /api/secrets/get",
  internal: {
    why: "a read spelled as POST so secret names stay out of URLs and logs; server to central only",
  },
  body: SecretRefBodySchema,
  response: z.object({ value: z.string().nullable() }),
});

export const secretsSet = defineEndpoint({
  route: "POST /api/secrets/set",
  internal: { why: "server to central secret store, never the browser" },
  body: SecretSetBodySchema,
});

export const secretsDelete = defineEndpoint({
  route: "POST /api/secrets/delete",
  internal: { why: "server to central secret store, never the browser" },
  body: SecretRefBodySchema,
});

export const secretsHas = defineEndpoint({
  route: "POST /api/secrets/has",
  internal: {
    why: "a read spelled as POST so secret names stay out of URLs and logs; server to central only",
  },
  body: SecretRefBodySchema,
  response: z.object({ has: z.boolean() }),
});

export const secretsMeta = defineEndpoint({
  route: "POST /api/secrets/meta",
  internal: {
    why: "a read spelled as POST so secret names stay out of URLs and logs; server to central only",
  },
  body: SecretRefBodySchema,
  response: SecretMetadataSchema,
});

export const secretsList = defineEndpoint({
  route: "POST /api/secrets/list",
  internal: {
    why: "a read spelled as POST so secret names stay out of URLs and logs; server to central only",
  },
  body: SecretNamespaceBodySchema,
  response: z.object({ keys: z.array(z.string()) }),
});

// ── Sealed namespaces: an ssh-agent per run, never the bytes ────────────────
//
// A sealed namespace's value (an SSH private key) is never returned by
// `secretsGet`, to any caller. A run that must USE it asks central to open an
// ssh-agent holding it: central spawns the agent on a socket in a 0700 dir of
// its own, adds the key over `ssh-add`'s stdin (never on disk, never over
// HTTP), and answers the socket path plus the key's PUBLIC half (so the
// caller's ssh pins exactly that identity). The run ends at `close`, at its
// `ttlMs` (the agent's own `-t` and central's timer), or when central next
// boots. Who may open: main for main's value, any other namespace only for its
// own overlay's — the same layering as a read, and nothing of main's to a
// checkout.

export const SecretAgentRunIdSchema = z
  .string()
  .regex(/^sar-[0-9a-f]{16}$/, "not an agent run id");

export const secretsAgentOpen = defineEndpoint({
  route: "POST /api/secrets/agent/open",
  internal: {
    why: "a backend or the deploy CLI asks central for an ssh-agent holding a sealed key; never the browser",
  },
  body: SecretRefBodySchema.extend({
    /** Why the run is opened, in words central's audit records (who: the caller header). */
    purpose: z.string().min(1).max(200),
    /** How long the run may live at most; central caps it at SECRET_AGENT_MAX_TTL_MS. */
    ttlMs: z.number().int().positive().max(SECRET_AGENT_MAX_TTL_MS),
  }),
  response: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("open"),
      runId: SecretAgentRunIdSchema,
      /** The agent's socket: `IdentityAgent=<socketPath>` / `SSH_AUTH_SOCK`. */
      socketPath: z.string(),
      /** The held key's public line (`ssh-ed25519 AAAA… comment`), for `IdentitiesOnly`. */
      publicKey: z.string(),
      /** The agent's pid, so the opener can end it at its own exit (a CLI's `process.exit`). */
      agentPid: z.number().int().positive(),
      /** Epoch ms after which the agent holds nothing and central ends it. */
      expiresAt: z.number(),
    }),
    /** No value is set for this key in the caller's view. */
    z.object({ kind: z.literal("unset") }),
  ]),
});

export const secretsAgentClose = defineEndpoint({
  route: "POST /api/secrets/agent/close",
  internal: {
    why: "the opener of an agent run ends it; server or CLI to central only",
  },
  body: z.object({ runId: SecretAgentRunIdSchema }),
  response: z.object({
    /** `gone`: it had already ended (expired, or central restarted since). */
    outcome: z.enum(["closed", "gone"]),
  }),
});
