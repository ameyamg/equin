// The store's layering, history and blob upgrade as pure functions over an
// in-memory blob — `store.ts` holds the blob, persists it and serializes writes;
// everything that decides WHERE a value lives and WHAT a write records is here,
// so it is tested without a keychain or a file.
//
// Layers: a `machine` namespace has one layer, the base. An `instance`
// namespace has the base (main's) plus one overlay per caller namespace: main
// reads and writes the base; any other namespace reads its overlay, falling
// through to the base, and writes only its overlay (a delete is a tombstone, so
// main's value does not reappear). A caller that names no namespace reads the
// base and may not write an instance namespace at all.
//
// Worktree access: what a caller that is not main gets of MAIN's values is the
// namespace's declared `worktrees` (`SecretWorktreeAccess`). Under `main-only`
// a value only main's layer holds is refused to it (its own overlay entry it
// still reads), and its write to a machine namespace is refused. Central's own
// in-process callers count as main.

import { z } from "zod";
import { MAIN_WORKTREE_NAME } from "@plugins/infra/plugins/namespace/core";
import {
  isSealedSecretNamespace,
  SECRET_HISTORY_LIMIT,
  SecretsError,
  SecretWriteSchema,
  type SecretMetadata,
  type SecretScope,
  type SecretWorktreeAccess,
  type SecretWrite,
} from "@plugins/infra/plugins/secrets/core";

export const STORE_VERSION = 2;

const EntrySchema = z.object({
  /** `null` is a tombstone: deleted, its history kept. */
  value: z.string().nullable(),
  updatedAt: z.number(),
  history: z.array(SecretWriteSchema),
});
export type Entry = z.infer<typeof EntrySchema>;

/** One layer: namespace → key → entry. */
const LayerSchema = z.record(z.string(), z.record(z.string(), EntrySchema));
type Layer = z.infer<typeof LayerSchema>;

const BlobV2Schema = z.object({
  version: z.literal(STORE_VERSION),
  /** The base layer: every machine namespace, and main's instance values. */
  namespaces: LayerSchema,
  /** Caller namespace → its own layer of instance namespaces. */
  overlays: z.record(z.string(), LayerSchema),
});
export type StoreBlob = z.infer<typeof BlobV2Schema>;

const BlobV1Schema = z.object({
  version: z.literal(1),
  namespaces: z.record(
    z.string(),
    z.record(
      z.string(),
      z.object({ value: z.string(), updatedAt: z.number() }),
    ),
  ),
});

export function emptyBlob(): StoreBlob {
  return { version: STORE_VERSION, namespaces: {}, overlays: {} };
}

/**
 * The decrypted blob as the current version. A v1 blob (one layer, no history)
 * upgrades in place: its entries become the base with an empty history, and no
 * overlays. Any other shape throws — never a guess at what it held.
 */
export function upgradeBlob(parsed: unknown): StoreBlob {
  const v2 = BlobV2Schema.safeParse(parsed);
  if (v2.success) return v2.data;
  const v1 = BlobV1Schema.safeParse(parsed);
  if (!v1.success) {
    throw new Error(
      `secrets: store has unexpected shape (neither v1 nor v${STORE_VERSION}): ${v2.error.message}`,
    );
  }
  const namespaces: Layer = {};
  for (const [ns, keys] of Object.entries(v1.data.namespaces)) {
    const layer: Record<string, Entry> = {};
    for (const [key, e] of Object.entries(keys)) {
      layer[key] = { value: e.value, updatedAt: e.updatedAt, history: [] };
    }
    namespaces[ns] = layer;
  }
  return { version: STORE_VERSION, namespaces, overlays: {} };
}

/** Who asks, about which kind of namespace. */
export interface Access {
  readonly scope: SecretScope;
  /** The caller's own namespace claim, `null` when it named none. */
  readonly caller: string | null;
  /**
   * Is the caller main — handed main's values whatever the namespace's worktree
   * access? Main's exact namespace over HTTP, or central's own in-process
   * callers. Never a missing claim: fail closed.
   */
  readonly main: boolean;
  /**
   * The namespace's declared worktree access, or `undeclared` when the request
   * carried none (a backend built before declarations existed) — handed out
   * like `main-only`.
   */
  readonly worktrees: SecretWorktreeAccess | { kind: "undeclared" };
}

const OPT_IN_NOTE =
  "Agent worktrees are never handed credentials that act on the outside world (the server, email, your accounts); a per-worktree opt-in for live writes is being designed (see infra/secrets' CLAUDE.md, Worktree access). Run it from main, or ask the user.";

function callerName(caller: string | null): string {
  return caller === null ? "a caller that named no namespace" : `"${caller}"`;
}

function refusedWhy(access: Access): string {
  return access.worktrees.kind === "undeclared"
    ? "the caller's build predates worktree-access declarations (rebase it)"
    : access.worktrees.why;
}

/** A non-main caller asked for a value only main is handed, or for a write only main makes. */
export class WorktreeRefusedError extends SecretsError {
  constructor(access: Access, namespace: string, what: "read" | "write") {
    super(
      what === "read"
        ? `Secrets: "${namespace}" holds ${refusedWhy(access)} — only main is handed it, and ${callerName(access.caller)} is not main. ${OPT_IN_NOTE}`
        : `Secrets: "${namespace}" holds ${refusedWhy(access)} — one value for every checkout, written only by main, and ${callerName(access.caller)} is not main. ${OPT_IN_NOTE}`,
    );
    this.name = "WorktreeRefusedError";
  }
}

/**
 * A read of a sealed namespace's value (`SEALED_SECRET_NAMESPACE_IDS`): refused
 * to every caller, main and central's own included — its value leaves central
 * only into an ssh-agent for one run (`agent-runs.ts`).
 */
export class SealedReadRefusedError extends SecretsError {
  constructor(namespace: string) {
    super(
      `Secrets: "${namespace}" is sealed — its values (SSH private keys) are never handed out as bytes, to any caller, main included. Use it through an agent run (withSecretAgent, infra/secrets server; for a server's deploy key, withServerDeployAgent in apps/deploy/servers). To investigate a box, use \`./equin box\`.`,
    );
    this.name = "SealedReadRefusedError";
  }
}

/** Does this namespace hand main's values to a caller that is not main? */
function handsMainValues(access: Access): boolean {
  return access.main || access.worktrees.kind === "readable";
}

/** A write to an instance namespace from a caller that named no namespace. */
export class InstanceWriteRefusedError extends SecretsError {
  constructor(namespace: string) {
    super(
      `Secrets: "${namespace}" is instance-scoped — its base layer is main's, and a caller that names no namespace (no secrets caller header) may not write it. Write it from a backend, which writes its own namespace's layer.`,
    );
    this.name = "InstanceWriteRefusedError";
  }
}

/** Does this caller own the base layer of an instance namespace? Main exactly — a composition namespace on main's checkout is not main. */
function isBaseOwner(caller: string | null): boolean {
  return caller === MAIN_WORKTREE_NAME;
}

/** The caller's overlay of an instance namespace, when it reads through one. */
function overlayOf(blob: StoreBlob, access: Access): Layer | undefined {
  if (access.scope !== "instance") return undefined;
  if (access.caller === null || isBaseOwner(access.caller)) return undefined;
  return blob.overlays[access.caller];
}

/** The entry the caller sees: its overlay's (a tombstone included), else the base's. */
export function readEntry(
  blob: StoreBlob,
  access: Access,
  namespace: string,
  key: string,
): Entry | undefined {
  return (
    overlayOf(blob, access)?.[namespace]?.[key] ??
    blob.namespaces[namespace]?.[key]
  );
}

/**
 * The value the caller sees. A `main-only` value in main's layer is refused to
 * a non-main caller (its own overlay entry, a tombstone included, it reads);
 * a key nobody set reads as unset, as `has` / `meta` already say.
 */
export function readValue(
  blob: StoreBlob,
  access: Access,
  namespace: string,
  key: string,
): string | undefined {
  // Judged by central's own record, never the request's declaration: a
  // checkout re-declaring the namespace unsealed gets the same refusal.
  if (isSealedSecretNamespace(namespace)) {
    throw new SealedReadRefusedError(namespace);
  }
  return layeredValue(blob, access, namespace, key);
}

/**
 * A sealed value, for the agent run that will hold it — the ONLY reader of a
 * sealed namespace (`agent-runs.ts`). Same layering as {@link readValue}, but
 * stricter about main's layer: whatever the declared worktree access, a caller
 * that is not main is handed only its own overlay's value, never main's.
 */
export function readSealedValue(
  blob: StoreBlob,
  access: Access,
  namespace: string,
  key: string,
): string | undefined {
  if (!isSealedSecretNamespace(namespace)) {
    throw new Error(
      `[secrets] "${namespace}" is not sealed — an agent run is opened only for a sealed namespace's key.`,
    );
  }
  return layeredValue(
    blob,
    // Never `readable` for a sealed value: main's layer is main's only.
    access.main ? access : { ...access, worktrees: sealedAccess(access) },
    namespace,
    key,
  );
}

function sealedAccess(access: Access): SecretWorktreeAccess {
  return {
    kind: "main-only",
    why:
      access.worktrees.kind === "undeclared"
        ? "a sealed SSH key"
        : access.worktrees.why,
  };
}

function layeredValue(
  blob: StoreBlob,
  access: Access,
  namespace: string,
  key: string,
): string | undefined {
  const own = overlayOf(blob, access)?.[namespace]?.[key];
  if (own !== undefined) return own.value ?? undefined;
  const base = blob.namespaces[namespace]?.[key];
  if (base?.value == null) return undefined;
  if (!handsMainValues(access)) {
    // A build from before declarations cannot read a refusal (its config
    // loader would fail its boot): it is told "unset" — closed, and nothing
    // of main's leaks.
    if (access.worktrees.kind === "undeclared") return undefined;
    throw new WorktreeRefusedError(access, namespace, "read");
  }
  return base.value;
}

export function metadataOf(
  blob: StoreBlob,
  access: Access,
  namespace: string,
  key: string,
): SecretMetadata {
  const entry = readEntry(blob, access, namespace, key);
  if (entry === undefined) return { set: false, history: [] };
  if (entry.value === null) return { set: false, history: entry.history };
  return { set: true, updatedAt: entry.updatedAt, history: entry.history };
}

/** Every key with a value the caller sees: the base's, plus its overlay's, minus its tombstones. */
export function listKeys(
  blob: StoreBlob,
  access: Access,
  namespace: string,
): string[] {
  const merged = new Map<string, Entry>(
    Object.entries(blob.namespaces[namespace] ?? {}),
  );
  for (const [key, e] of Object.entries(
    overlayOf(blob, access)?.[namespace] ?? {},
  )) {
    merged.set(key, e);
  }
  return [...merged].filter(([, e]) => e.value !== null).map(([k]) => k);
}

/**
 * Refuse a write to an instance namespace from a caller that named no
 * namespace, and a non-main write to a `main-only` machine namespace: it has
 * no layer of its own, so the write would replace main's value. A `readable`
 * machine namespace is shared both ways, as before (a Claude account added or
 * removed from any checkout's Settings).
 */
function assertMayWrite(access: Access, namespace: string): void {
  if (access.scope === "instance" && access.caller === null) {
    throw new InstanceWriteRefusedError(namespace);
  }
  if (access.scope === "machine" && !handsMainValues(access)) {
    throw new WorktreeRefusedError(access, namespace, "write");
  }
}

/** The layer this caller's writes land in, created on demand (after {@link assertMayWrite}). */
function writeLayer(blob: StoreBlob, access: Access): Layer {
  if (
    access.scope === "machine" ||
    access.caller === null ||
    isBaseOwner(access.caller)
  ) {
    return blob.namespaces;
  }
  return (blob.overlays[access.caller] ??= {});
}

/**
 * Set (`value`) or delete (`null`) one entry in the caller's layer, appending
 * the write to its history (the last {@link SECRET_HISTORY_LIMIT}). `changed`
 * compares with the value the caller saw before — its overlay's or the base's.
 * Deleting what the caller does not see is no write. Answers whether the blob
 * changed (so the caller persists only then).
 */
export function applyWrite(
  blob: StoreBlob,
  access: Access,
  namespace: string,
  key: string,
  value: string | null,
  now: number,
): boolean {
  assertMayWrite(access, namespace);
  // A caller main's values are not handed to compares with its own layer only:
  // `changed` against main's value would tell it whether it guessed that value.
  const seen =
    (handsMainValues(access)
      ? readEntry(blob, access, namespace, key)
      : overlayOf(blob, access)?.[namespace]?.[key]
    )?.value ?? null;
  // A delete is a no-op only when the caller sees nothing set: deleting main's
  // value from an overlay tombstones it there (it says unset, as before).
  if (
    value === null &&
    (readEntry(blob, access, namespace, key)?.value ?? null) === null
  )
    return false;
  const target = writeLayer(blob, access);
  const own = target[namespace]?.[key];
  const write: SecretWrite = {
    at: now,
    op: value === null ? "delete" : "set",
    by: access.caller,
    changed: seen !== value,
  };
  const history = [...(own?.history ?? []), write].slice(-SECRET_HISTORY_LIMIT);
  (target[namespace] ??= {})[key] = { value, updatedAt: now, history };
  return true;
}
