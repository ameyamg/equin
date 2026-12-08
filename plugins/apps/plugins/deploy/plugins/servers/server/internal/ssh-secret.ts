import {
  withSecretAgent,
  type SecretAgent,
} from "@plugins/infra/plugins/secrets/server";
import { defineSecretNamespace } from "@plugins/infra/plugins/secrets/core";

/**
 * The secrets namespace holding each server's SSH private key, keyed by server
 * id. Declared once here, beside the accessor, so no site in this plugin spells
 * the string a second time.
 *
 * SEALED (research/2026-11-25-global-box-investigation-access.md §5): the key
 * is root on the box, so central never returns it as bytes — to anyone, main
 * included. `getSecret` on it is a type error, and central refuses the read
 * whatever the request declares (it judges by its own record,
 * `SEALED_SECRET_NAMESPACE_IDS`). The key is USED only through
 * {@link withServerDeployAgent}: an ssh-agent central holds for one bounded,
 * audited run. Agents investigate a box through `./equin box` (the inspect key).
 */
export const SSH_SECRET_NAMESPACE = defineSecretNamespace("deploy-ssh", {
  scope: "instance",
  worktrees: {
    kind: "main-only",
    why: "each server's deploy SSH key (root on the box; agents read it through `./equin box`, which uses the inspect key)",
  },
  sealed: "ssh-key",
});

/**
 * Run `fn` with server `serverId`'s deploy key loaded in an ssh-agent central
 * opens for this run — the ONLY way to use the deploy key. `fn` gets an
 * `SshCredential` (`{ agent }`) to spread into an `SshTarget`; the agent is
 * closed when `fn` settles, and holds the key no longer than `ttlMs` anyway.
 * `purpose` is recorded in central's audit beside the caller's namespace.
 *
 * `no-key`: no key is stored for the server (registered but not yet keyed) —
 * a state, never an empty credential. Not main: a key main stored is refused
 * (`SecretsRefusedError`, central's message); a key the checkout stored itself
 * (its own overlay) it may use.
 */
export async function withServerDeployAgent<T>(
  serverId: string,
  opts: { purpose: string; ttlMs: number },
  fn: (credential: { agent: SecretAgent }) => Promise<T>,
): Promise<{ kind: "ran"; value: T } | { kind: "no-key" }> {
  const run = await withSecretAgent(
    { namespace: SSH_SECRET_NAMESPACE, key: serverId },
    opts,
    (agent) => fn({ agent }),
  );
  return run.kind === "unset" ? { kind: "no-key" } : run;
}
