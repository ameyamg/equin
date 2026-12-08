import { getSecret, setSecret } from "@plugins/infra/plugins/secrets/server";
import {
  derivePublicKey,
  generateEd25519Keypair,
} from "@plugins/apps/plugins/deploy/plugins/servers/server";
import { LINK_ACCOUNT, LINK_KEY_NAMESPACE } from "../../core";

/**
 * A server's link key, as a discriminated result: `missing` until a converge
 * of one of the server's sites minted and installed it. Never a fallback to
 * the deploy key: until the user deploys once, the box has no link account,
 * and the reader says so. Callers provide the `SecretStore` host service
 * themselves where no graph boots (a CLI process).
 */
export async function readLinkKey(
  serverId: string,
): Promise<{ kind: "set"; privateKey: string } | { kind: "missing" }> {
  const privateKey = await getSecret({
    namespace: LINK_KEY_NAMESPACE,
    key: serverId,
  });
  return privateKey ? { kind: "set", privateKey } : { kind: "missing" };
}

/**
 * The link key pair converge installs, minting it on first use. Only converge
 * calls it; every other reader (the box link, host-query) reads with
 * {@link readLinkKey} and refuses on `missing`.
 *
 * Two first converges of one server's sites can both find no key and mint.
 * The Deploy app never runs them together (a deploy run claims its whole
 * server), so only hand-run CLI converges can; and the secret store has no
 * create-if-absent. So the minted key is written and then READ BACK, and the
 * stored one is what is returned: whoever wrote last, every converge that
 * reads after it installs the same key. The window left (both read back
 * before the second write) is caught by the converge itself, which compares
 * the stored key with the one it installed once its script ran
 * ({@link readLinkKey}) and warns; the next deploy repairs it.
 */
export async function ensureLinkKey(
  serverId: string,
): Promise<{ privateKey: string; publicKey: string }> {
  const ref = { namespace: LINK_KEY_NAMESPACE, key: serverId };
  const comment = `${LINK_ACCOUNT}-${serverId}`;
  const existing = await getSecret(ref);
  if (existing) {
    return {
      privateKey: existing,
      publicKey: await derivePublicKey(existing, comment),
    };
  }
  const pair = await generateEd25519Keypair(comment);
  await setSecret(ref, pair.privateKey);
  const stored = await getSecret(ref);
  if (!stored) {
    throw new Error(
      `ensureLinkKey: the link key for ${serverId} was written and reads back missing`,
    );
  }
  if (stored === pair.privateKey) return pair;
  return {
    privateKey: stored,
    publicKey: await derivePublicKey(stored, comment),
  };
}
