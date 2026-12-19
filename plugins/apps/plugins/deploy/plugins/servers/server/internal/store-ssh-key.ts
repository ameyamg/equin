import { eq } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { setSecret } from "@plugins/infra/plugins/secrets/server";
import { HttpError } from "@plugins/infra/plugins/endpoints/server";
import { _deployServers } from "./tables";
import { type ServerRow } from "./project-server";
import { SSH_SECRET_NAMESPACE } from "./ssh-secret";
import { deployServerIdKind } from "../../core/id-kind";
import { LEGACY_IDS } from "@plugins/framework/plugins/product-name/core";
import { generateEd25519Keypair } from "./ssh-keygen";

/**
 * Give a server a fresh ed25519 key — Generate key's write: the pair made on
 * this machine, the private half into the secrets store, the public half on
 * the row. No replace guard: a caller replacing a key decides that first.
 */
export async function generateServerSshKey(
  serverId: string,
): Promise<ServerRow> {
  assertMayHoldDeployKey(await readServerRow(serverId));
  const keypair = await generateEd25519Keypair(
    `${LEGACY_IDS.deployKeyCommentPrefix}${serverId}`,
  );
  return storeSshKey(serverId, keypair);
}

/**
 * The tail every key-write path shares: stash the private half, then record the
 * public half on the row.
 *
 * The ordering is load-bearing. `setSecret` first means that if the secrets
 * store is unreachable the column stays NULL, so the row never advertises a key
 * we do not hold — the reverse order would produce exactly the "configured but
 * unusable" state this whole design exists to make unrepresentable. The row
 * update is also what fires the change-feed push refreshing `deploy.servers`;
 * the secret write alone is invisible to it — so the UPDATE runs even when the
 * public key is unchanged (the change feed fires per statement; the derived
 * `updatedAt` then simply stays put).
 */
export async function storeSshKey(
  serverId: string,
  key: { privateKey: string; publicKey: string },
): Promise<ServerRow> {
  // Refused BEFORE the secret is written: an enrolled machine must not even
  // have a private key stashed for it. The table's CHECK
  // (deploy_servers_enrolled_has_no_deploy_key) is the floor if enrollment
  // lands between this read and the update below.
  assertMayHoldDeployKey(await readServerRow(serverId));
  await setSecret(
    { namespace: SSH_SECRET_NAMESPACE, key: serverId },
    key.privateKey,
  );
  const [row] = await db
    .update(_deployServers)
    .set({ sshPublicKey: key.publicKey })
    .where(eq(_deployServers.id, deployServerIdKind.key(serverId)))
    .returning();
  if (!row) throw new HttpError(404, "Not found");
  return row;
}

async function readServerRow(serverId: string): Promise<ServerRow> {
  const [row] = await db
    .select()
    .from(_deployServers)
    .where(eq(_deployServers.id, deployServerIdKind.key(serverId)));
  if (!row) throw new HttpError(404, "Not found");
  return row;
}

/**
 * A machine enrolled for box access (`./equin box enroll`) holds no deploy
 * key by design: the deploy key is a standing root login, and the machine is
 * meant to be changed only inside a window the user approves with Touch ID.
 * Minting, pasting or importing one would undo that, and would leave the
 * machine un-enrollable (`box enroll` refuses a server holding a deploy key).
 * Every key write goes through `storeSshKey`, which calls this.
 */
export function assertMayHoldDeployKey(
  row: Pick<ServerRow, "name" | "boxEnrolledAt">,
): void {
  if (row.boxEnrolledAt !== null)
    throw new HttpError(
      409,
      `"${row.name}" is enrolled for box access (./equin box enroll): it holds no deploy key by design, so none can be generated or imported for it. Agents reach it through box access; to re-install that, run ./equin box enroll ${row.name} --user <your login> from main's checkout.`,
    );
}

/**
 * Guards a destructive key write behind an explicit `replace`.
 *
 * Keyed on the column rather than `hasSecret`: it is cheaper, it agrees with
 * what the UI shows, and it means a legacy *unusable* stored key (pasted before
 * validation existed, so never derived) no longer 409-blocks the user out of
 * generating a working one.
 */
export function assertReplaceAllowed(row: ServerRow, replace?: boolean): void {
  if (row.sshPublicKey !== null && !replace) {
    throw new HttpError(
      409,
      "An SSH key is already configured for this server. Pass replace: true to overwrite it.",
    );
  }
}
