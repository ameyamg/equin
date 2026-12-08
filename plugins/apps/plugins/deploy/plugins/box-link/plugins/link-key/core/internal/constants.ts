import { defineSecretNamespace } from "@plugins/infra/plugins/secrets/core";

/**
 * The link key: what this computer reaches a deployed site's gateway with.
 * Design: `research/2026-11-25-global-box-investigation-access.md` §5 item 2.
 *
 * The box link's tunnels and host-query's reads and writes only ever need the
 * box gateway's loopback port, so they log in as this account, whose key can
 * do exactly that: forward to the server's deployments' loopback ports and
 * nothing else — no command, no shell, no other port. The deploy key (root)
 * is left to deploy runs.
 */

/** The box account the link key logs in as. Never root, never a run user. */
export const LINK_ACCOUNT = "equin-link";

/**
 * The account's login shell. sshd runs a forced command through it, so even
 * a key line that lost its `command=` would run nothing.
 */
export const LINK_SHELL = "/usr/sbin/nologin";

/**
 * Each server's link key (ed25519, private half), keyed by server id.
 *
 * **`main-only`**: a forward reaches the gateway's loopback port, where a
 * request carrying no forwarding headers counts as the OWNER — it can stop
 * backends. So this key is as strong as the owner's session on every site of
 * the server, and no worktree is handed main's.
 *
 * **`instance` scope**, like the deploy key (`deploy-ssh`) and unlike the
 * inspect key (machine): the link key is minted and installed by the instance
 * whose deploy key converges the box, and read by the instance that links it
 * — main for every real box. A server a worktree registered and deploys with
 * its own deploy key (its overlay) gets its own link key there; a machine
 * namespace would refuse that worktree's mint (non-main writes to a
 * `main-only` machine namespace are refused) and fail its converge.
 */
export const LINK_KEY_NAMESPACE = defineSecretNamespace("deploy-link", {
  scope: "instance",
  worktrees: {
    kind: "main-only",
    why: "each server's link key: it forwards to the box gateway's loopback ports, where an unforwarded request is the owner",
  },
});
