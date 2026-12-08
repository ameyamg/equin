import { copyFile } from "node:fs/promises";
import { eq } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { sshRun, sshUpload } from "@plugins/infra/plugins/ssh/server";
import {
  relativeToDataRoot,
  type DataDir,
} from "@plugins/infra/plugins/paths/core";
import { _deployDeployments } from "@plugins/apps/plugins/deploy/plugins/deployments/server";
import { deploymentIdKind } from "@plugins/apps/plugins/deploy/plugins/deployments/core";
import { deployServerIdKind } from "@plugins/apps/plugins/deploy/plugins/servers/core";
import { withServerDeployAgent } from "@plugins/apps/plugins/deploy/plugins/servers/server";
import { resolveServerSshEndpoint } from "@plugins/apps/plugins/deploy/plugins/health/server";
import { sshSessions } from "../../server/internal/host-query";
import { SSH_TIMEOUT_MS } from "../../server/internal/query-over-ssh";
import { deployHostStandIns } from "../../server/internal/tables";
import {
  uploadOverSsh,
  type BoxUploadAnswer,
  type UploadTarget,
} from "./upload";

/** A file transfer's whole budget: minutes of legitimate upload, like `sshUpload`'s own. */
const UPLOAD_TIMEOUT_MS = 600_000;
/** The deploy key's agent run: the mkdir, the transfer, and central's open and close. */
const UPLOAD_AGENT_TTL_MS = UPLOAD_TIMEOUT_MS + SSH_TIMEOUT_MS + 60_000;

/**
 * Copy the local file `localPath` into the declared data dir `dir` of a
 * deployment's box, as `name` — the file half of `hostOnlyWriteOverSsh`: a
 * caller stages a file there (scp, landing beside its name and renamed in
 * place), then asks a host-only route to take it.
 *
 * The dir's place on the box is the install's data root (`deriveInstall`'s
 * `EQUIN_DIR`) joined with the dir's place under any data root
 * (`relativeToDataRoot`). The file lands in a root-only stage first and the
 * run user moves it into its data dir (`BOX_DELIVER_SH`): root never writes
 * in a dir the run user owns. Running as the run user takes root, so this
 * dials with the DEPLOY key, unlike the read-only queries: through central's agent run for this transfer
 * (`withServerDeployAgent`), never the key's bytes. Same session semaphore as
 * the queries. A stand-in server (`markServerBoxIsThisInstance`) is answered
 * by copying into this instance's own `dir`.
 */
export function uploadToBoxDataDir(
  deploymentId: string,
  dir: DataDir,
  localPath: string,
  name: string,
): Promise<BoxUploadAnswer> {
  return sshSessions.run(() =>
    uploadOverSsh(
      {
        withDeployment: (id, onResolved) => withUploadTarget(id, onResolved),
        sshRun: (target, argv, opts) =>
          sshRun({ ...target, timeoutMs: SSH_TIMEOUT_MS }, argv, opts),
        sshUpload,
        copyLocal: async (from, into, file) => {
          await into.ensure();
          await copyFile(from, into.file(file));
        },
        relativeToDataRoot: (d) => relativeToDataRoot(d),
      },
      deploymentId,
      dir,
      localPath,
      name,
    ),
  );
}

/** Resolve the deployment's box and hold the deploy key's agent run around `onResolved`. */
async function withUploadTarget(
  deploymentId: string,
  onResolved: (resolved: UploadTarget) => Promise<BoxUploadAnswer>,
): Promise<BoxUploadAnswer> {
  const [deployment] = await db
    .select()
    .from(_deployDeployments)
    .where(eq(_deployDeployments.id, deploymentIdKind.key(deploymentId)));
  if (!deployment) return onResolved({ kind: "not-found" });

  const [standIn] = await db
    .select({ serverId: deployHostStandIns.serverId })
    .from(deployHostStandIns)
    .where(
      eq(
        deployHostStandIns.serverId,
        deployServerIdKind.key(deployment.serverId),
      ),
    );
  if (standIn) return onResolved({ kind: "this-instance" });

  // Never learns a host key it would not persist: an unverified server is
  // refused rather than trusted. The dial is bounded tightly by the SSH
  // layer; the budget is the transfer's.
  const ssh = await resolveServerSshEndpoint(
    deployment.serverId,
    "require-pinned",
    { timeoutMs: Math.max(SSH_TIMEOUT_MS, UPLOAD_TIMEOUT_MS) },
  );
  switch (ssh.kind) {
    case "not-found":
      // FK cascade deletes the deployment with its server, so this is a race.
      return onResolved({ kind: "not-found" });
    case "unpinned":
      return onResolved({ kind: "unverified" });
    case "ready": {
      const run = await withServerDeployAgent(
        deployment.serverId,
        {
          purpose: `upload a file to ${deployment.compositionId}'s box (host-query)`,
          ttlMs: UPLOAD_AGENT_TTL_MS,
        },
        (credential) =>
          onResolved({
            kind: "ready",
            target: { ...ssh.endpoint, ...credential },
            compositionId: deployment.compositionId,
          }),
      );
      return run.kind === "no-key"
        ? onResolved({ kind: "no-ssh-key" })
        : run.value;
    }
  }
}
