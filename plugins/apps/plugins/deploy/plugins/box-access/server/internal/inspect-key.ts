import { getSecret, setSecret } from "@plugins/infra/plugins/secrets/server";
import type { SecretNamespace } from "@plugins/infra/plugins/secrets/core";
import {
  derivePublicKey,
  generateEd25519Keypair,
} from "@plugins/apps/plugins/deploy/plugins/servers/server";
import {
  INSPECT_KEY_NAMESPACE,
  ROOT_OP_KEY_NAMESPACE,
  SITE_KEY_NAMESPACE,
} from "../../core";

/** A box-access tier: 1 read-only (equin-inspect), 2 a site (equin-site-<site>, one key per server for every site's account), 3 root. */
export type BoxTier = 1 | 2 | 3;

const TIER_KEYS: Record<
  BoxTier,
  { namespace: SecretNamespace<null>; comment: (serverId: string) => string }
> = {
  1: {
    namespace: INSPECT_KEY_NAMESPACE,
    comment: (id) => `equin-inspect-${id}`,
  },
  2: { namespace: SITE_KEY_NAMESPACE, comment: (id) => `equin-site-${id}` },
  3: {
    namespace: ROOT_OP_KEY_NAMESPACE,
    comment: (id) => `equin-root-op-${id}`,
  },
};

/** The comment ending a tier's `authorized_keys` line (converge owns root's tier-3 line by it). */
export function tierKeyComment(tier: BoxTier, serverId: string): string {
  return TIER_KEYS[tier].comment(serverId);
}

/**
 * A server's key for `tier`, as a discriminated result: `missing` until a
 * converge of one of the server's sites minted and installed it. Callers
 * provide the `SecretStore` host service themselves (a CLI process boots no
 * graph).
 */
export async function readTierKey(
  tier: BoxTier,
  serverId: string,
): Promise<{ kind: "set"; privateKey: string } | { kind: "missing" }> {
  const privateKey = await getSecret({
    namespace: TIER_KEYS[tier].namespace,
    key: serverId,
  });
  return privateKey ? { kind: "set", privateKey } : { kind: "missing" };
}

/**
 * A tier key's public line for converge to install, minting the pair on first
 * use. Only converge calls it, so two writers never race: every other reader
 * reads with {@link readTierKey} and refuses on `missing`.
 */
export async function ensureTierPublicKey(
  tier: BoxTier,
  serverId: string,
): Promise<string> {
  const ref = { namespace: TIER_KEYS[tier].namespace, key: serverId };
  const comment = tierKeyComment(tier, serverId);
  const existing = await getSecret(ref);
  if (existing) return derivePublicKey(existing, comment);
  const pair = await generateEd25519Keypair(comment);
  await setSecret(ref, pair.privateKey);
  return pair.publicKey;
}

/** The inspect key (tier 1): {@link readTierKey}(1, …). */
export const readInspectKey = (serverId: string) => readTierKey(1, serverId);

/** The inspect key's public line (tier 1): {@link ensureTierPublicKey}(1, …). */
export const ensureInspectPublicKey = (serverId: string) =>
  ensureTierPublicKey(1, serverId);
