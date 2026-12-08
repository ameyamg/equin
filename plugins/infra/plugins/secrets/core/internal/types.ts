import { z } from "zod";
import { cappedList } from "@plugins/packages/plugins/list-bound/core";
import { isNamespace } from "@plugins/infra/plugins/namespace/core";

/**
 * Who a secret's value belongs to — declared once, at the namespace's
 * definition, never per call:
 *
 * - `machine`  — the user's: one value for every namespace on this computer
 *   (an OAuth token, a Claude account, a config field's API key). Sign in
 *   once, every worktree works.
 * - `instance` — the instance writing it, like its DB rows (what main deploys:
 *   deploy credentials). Main's value is the base layer; every other namespace
 *   reads through its own overlay and writes only there.
 */
export type SecretScope = "machine" | "instance";
export const SECRET_SCOPES = [
  "machine",
  "instance",
] as const satisfies readonly SecretScope[];

/**
 * What a caller that is not main (an agent worktree's backend, a composition,
 * a CLI or process that names no namespace) gets of main's values — declared
 * once, at the namespace's definition, so every namespace decides (a new one
 * that does not is a tsc error):
 *
 * - `readable`  — it reads main's value. Only for what cannot act on the
 *   outside world, or whose power is bounded elsewhere (the box's read-only
 *   inspect key). A write to a `machine` namespace is still main's only: it
 *   would replace the value every checkout reads.
 * - `main-only` — main's value is never handed to it: a read of a value only
 *   main's layer holds is refused, naming `why`. An `instance` namespace keeps
 *   the caller's own overlay (what it set itself it reads back); a `machine`
 *   namespace has no layer of its own, so its writes are refused too.
 *
 * `why` says what the value is, in words a refusal can quote.
 */
export type SecretWorktreeAccess =
  { kind: "readable"; why: string } | { kind: "main-only"; why: string };
export const SECRET_WORKTREE_ACCESS_KINDS = [
  "readable",
  "main-only",
] as const satisfies readonly SecretWorktreeAccess["kind"][];

/**
 * What a SEALED namespace holds: values central never hands out as bytes, to
 * anyone (main included). Only one kind today:
 *
 * - `ssh-key` — an OpenSSH private key. Instead of its bytes, central serves
 *   an ssh-agent holding it for one bounded run (`secretsAgentOpen`): the key
 *   goes from central's memory into the agent over `ssh-add`'s stdin, never
 *   onto disk or over HTTP, and the caller's `ssh` signs through the agent's
 *   socket. Design: research/2026-11-25-global-box-investigation-access.md §5.
 */
export type SecretSeal = "ssh-key";

/**
 * The closed record of sealed namespaces, by id. Central judges sealing from
 * THIS list — never from a request's own declaration — so a checkout that
 * re-declares a namespace unsealed still gets nothing; `defineSecretNamespace`
 * refuses a declaration that disagrees with it (sealed and not listed, or
 * listed and not sealed). The agent-policy guard reads it too. Adding a
 * namespace here is a reviewed edit, like `central/internal/legacy-scope.ts`.
 */
export const SEALED_SECRET_NAMESPACE_IDS = [
  "deploy-ssh",
] as const satisfies readonly string[];

/** Is `id` a sealed namespace (central's closed record)? */
export function isSealedSecretNamespace(id: string): boolean {
  return (SEALED_SECRET_NAMESPACE_IDS as readonly string[]).includes(id);
}

/**
 * The namespaces central knows are `main-only`: those declared so when
 * worktree access was introduced, and every later one whose value reaches
 * the owner's power on a box (`deploy-link`: a forward to the gateway's
 * loopback port, where an unforwarded request is the owner). A request
 * claiming `readable` for one is refused (as a `machine` claim for a known
 * instance namespace is), so a checkout that edits its own declaration to get
 * past a refusal is not handed main's keys or tokens for it. Central runs
 * main's code, so this record is main's, not the caller's. The agent-policy
 * guard (`guard/`) reads it too: an agent's command naming one is refused.
 */
export const KNOWN_MAIN_ONLY_SECRET_NAMESPACE_IDS = [
  "auth-tokens",
  "config-fields",
  "deploy-link",
  "deploy-ssh",
  "deploy-secrets",
  "deploy-secret-grants",
  "site-feeds",
] as const satisfies readonly string[];

/** Is `id` one central knows is main-only (its closed record)? */
export function isKnownMainOnlySecretNamespace(id: string): boolean {
  return (KNOWN_MAIN_ONLY_SECRET_NAMESPACE_IDS as readonly string[]).includes(
    id,
  );
}

declare const SECRET_NAMESPACE_BRAND: unique symbol;

/**
 * A declared secrets namespace: its id, its scope, what non-main callers get
 * of it, and whether it is sealed (`Seal`: `null` for an ordinary namespace).
 * Minted only by `defineSecretNamespace`, so a `SecretRef` naming an
 * undeclared namespace — or one whose scope or worktree access nobody chose —
 * does not compile.
 */
export interface SecretNamespace<
  Seal extends SecretSeal | null = SecretSeal | null,
> {
  readonly id: string;
  readonly scope: SecretScope;
  readonly worktrees: SecretWorktreeAccess;
  readonly sealed: Seal;
  readonly [SECRET_NAMESPACE_BRAND]: true;
}

/**
 * A key in a namespace. Without a type argument: any namespace, sealed or not
 * (what writes, `has`, metadata and listing take). A READ of the value takes a
 * {@link ReadableSecretRef}, so `getSecret` on a sealed namespace is a type
 * error; a sealed one is used through `withSecretAgent` instead.
 */
export interface SecretRef<Seal extends SecretSeal | null = SecretSeal | null> {
  namespace: SecretNamespace<Seal>;
  key: string;
}

/** A ref whose value may be read as bytes: an unsealed namespace's. */
export type ReadableSecretRef = SecretRef<null>;

/** A ref to a sealed value: never read, only served through an agent run. */
export type SealedSecretRef = SecretRef<SecretSeal>;

/** The longest an agent run may live: central's cap on `ttlMs`. */
export const SECRET_AGENT_MAX_TTL_MS = 2 * 60 * 60_000;

/** The most recent writes an entry remembers. */
export const SECRET_HISTORY_LIMIT = 20;

/**
 * One write to an entry: when, what, by which caller namespace (`null`: a
 * caller that declared none — central's own in-process callers, a CLI), and
 * whether the value differs from the one it replaced. Never a value or a digest.
 */
export const SecretWriteSchema = z.object({
  at: z.number(),
  op: z.enum(["set", "delete"]),
  /** The writer's namespace, validated here so a reader can treat it as one. */
  by: z.string().refine(isNamespace, { message: "not a namespace" }).nullable(),
  changed: z.boolean(),
});
export type SecretWrite = z.infer<typeof SecretWriteSchema>;

export const SecretMetadataSchema = z.object({
  set: z.boolean(),
  updatedAt: z.number().optional(),
  /**
   * Oldest first, the last {@link SECRET_HISTORY_LIMIT} writes. Defaulted: a
   * central built before history existed answers without it.
   */
  history: cappedList(SecretWriteSchema, { max: SECRET_HISTORY_LIMIT }).default(
    [],
  ),
});
/** `{ set, updatedAt?, history }` — never the value. */
export type SecretMetadata = z.infer<typeof SecretMetadataSchema>;
