import { defineHostService } from "@plugins/framework/plugins/server-core/core";
import { wallNow } from "@plugins/packages/plugins/deadline/core";
import type {
  ReadableSecretRef,
  SealedSecretRef,
  SecretMetadata,
  SecretNamespace,
  SecretRef,
} from "@plugins/infra/plugins/secrets/core";

/**
 * Where the secrets live, as this host reaches them. On the computer it is the
 * central runtime (the encrypted blob, the keychain), reached over HTTP
 * through the gateway — this plugin's `machine/` half. There is no browser
 * provider: a host without the computer has no secrets store, so (portability
 * rule 3, `boundaries/core`) this barrel and every server barrel loading it
 * are not portable, and no browser host boots them.
 *
 * A process that runs this code WITHOUT booting a graph (a `./equin` verb, an
 * agent process) names the provider itself:
 * `provideHostServicesUnbooted([SecretStore.provide(centralSecretStore)])`,
 * `centralSecretStore` from `infra/secrets/cli` (or `centralSecretStoreFor(ns)`
 * when it acts for a namespace it knows but did not declare).
 *
 * Every ref names a declared `SecretNamespace`; an `instance` one is read and
 * written in the caller's own layer (main's is the base) — see the plugin's
 * CLAUDE.md.
 */
export interface SecretStoreImpl {
  /** A value as bytes — never a sealed namespace's (a type error, and central refuses it). */
  get(ref: ReadableSecretRef): Promise<string | undefined>;
  set(ref: SecretRef, value: string): Promise<void>;
  delete(ref: SecretRef): Promise<void>;
  has(ref: SecretRef): Promise<boolean>;
  metadata(ref: SecretRef): Promise<SecretMetadata>;
  listKeys(namespace: SecretNamespace): Promise<string[]>;
  /** Open an ssh-agent run holding a sealed key — see {@link withSecretAgent}. */
  openAgent(
    ref: SealedSecretRef,
    opts: { purpose: string; ttlMs: number },
  ): Promise<SecretAgentGrant | { kind: "unset" }>;
  /** End a run this caller opened; `gone` when it had already ended. */
  closeAgent(runId: string): Promise<"closed" | "gone">;
}

/** An open agent run, as central answered it. */
export interface SecretAgentGrant {
  kind: "open";
  runId: string;
  /** The agent's socket — `IdentityAgent=<socketPath>`. */
  socketPath: string;
  /** The held key's public line, for `IdentitiesOnly`. */
  publicKey: string;
  agentPid: number;
  expiresAt: number;
}

/** What a run's callback is handed: the agent to sign through, never the key. */
export interface SecretAgent {
  readonly socketPath: string;
  readonly publicKey: string;
}

export const SecretStore = defineHostService<SecretStoreImpl>("secrets.store");

/** A value as bytes. A sealed ref does not type-check: use {@link withSecretAgent}. */
export function getSecret(ref: ReadableSecretRef): Promise<string | undefined> {
  return SecretStore.get().get(ref);
}

export function setSecret(ref: SecretRef, value: string): Promise<void> {
  return SecretStore.get().set(ref, value);
}

export function deleteSecret(ref: SecretRef): Promise<void> {
  return SecretStore.get().delete(ref);
}

export function hasSecret(ref: SecretRef): Promise<boolean> {
  return SecretStore.get().has(ref);
}

/** `{ set, updatedAt?, history }` — never the value. */
export function getSecretMetadata(ref: SecretRef): Promise<SecretMetadata> {
  return SecretStore.get().metadata(ref);
}

export function listKeysInNamespace(
  namespace: SecretNamespace,
): Promise<string[]> {
  return SecretStore.get().listKeys(namespace);
}

/** The signals that end a process whose agent run must end with it. */
const AGENT_END_SIGNALS = ["SIGTERM", "SIGINT", "SIGHUP"] as const;

/**
 * Use a sealed SSH key for one bounded run, without ever holding its bytes:
 * central opens an ssh-agent holding it (`ttlMs` at most, central's cap
 * `SECRET_AGENT_MAX_TTL_MS`), `fn` signs through its socket, and the run is
 * closed when `fn` settles. Answers `unset` when the caller's view holds no
 * value for the key (central refuses — `SecretsRefusedError` — when it is
 * main's and the caller is not main).
 *
 * A process that exits mid-run (`process.exit` in a CLI's refusal) or is
 * killed by SIGTERM / SIGINT / SIGHUP never reaches the `finally`: an `exit`
 * hook and signal handlers end the agent synchronously instead (SIGTERM to its
 * pid, while the run has not expired — after its expiry central has ended it
 * and the pid may name another process), and central's record of the run goes
 * at its expiry, signalling nothing that is no longer that agent. SIGKILL
 * cannot be caught: then the agent's own `-t` bounds the key. The agent holds the key no longer than
 * `ttlMs` either way (its own `-t`).
 */
export async function withSecretAgent<T>(
  ref: SealedSecretRef,
  opts: { purpose: string; ttlMs: number },
  fn: (agent: SecretAgent) => Promise<T>,
): Promise<{ kind: "ran"; value: T } | { kind: "unset" }> {
  const store = SecretStore.get();
  const grant = await store.openAgent(ref, opts);
  if (grant.kind === "unset") return grant;
  // Ending the agent from this process when it dies before the `finally`:
  // a CLI refusal's `process.exit` runs `exit` hooks only, and a leg the
  // deployments supervisor kills by signal runs none — without these the
  // root-capable agent would stay up for its whole ttl. Central's record of
  // the run then goes at its close or expiry, which signals the pid only while
  // it is still that agent (`isOurAgent`, central's agent-runs).
  let ended = false;
  const endAgent = () => {
    if (ended) return;
    ended = true;
    // Central's expiry is on the wall clock: past it, the pid may be reused.
    if (wallNow("expiry") >= grant.expiresAt) return;
    try {
      process.kill(grant.agentPid, "SIGTERM");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ESRCH") throw err;
    }
  };
  const onSignal = (signal: NodeJS.Signals) => {
    endAgent();
    removeHooks();
    // The signal's own behaviour proceeds: another handler (an op CLI's,
    // which turns it into `process.exit`) gets it as before; with none, the
    // default — death by that signal — is re-raised.
    if (process.listenerCount(signal) === 0) process.kill(process.pid, signal);
  };
  const removeHooks = () => {
    process.removeListener("exit", endAgent);
    for (const signal of AGENT_END_SIGNALS)
      process.removeListener(signal, onSignal);
  };
  process.once("exit", endAgent);
  for (const signal of AGENT_END_SIGNALS) process.on(signal, onSignal);
  try {
    const value = await fn({
      socketPath: grant.socketPath,
      publicKey: grant.publicKey,
    });
    return { kind: "ran", value };
  } finally {
    removeHooks();
    await store.closeAgent(grant.runId);
  }
}
