import type {
  SshRunResult,
  SshTarget,
  SshUploadResult,
} from "@plugins/infra/plugins/ssh/server";
import type { DataDir } from "@plugins/infra/plugins/paths/core";
import { deriveInstall } from "@plugins/apps/plugins/deploy/plugins/deployments/core";
import type { HostQueryFailure } from "../../core";

/** What copying one file into a box's data dir answered. */
export type BoxUploadAnswer =
  | { kind: "uploaded" }
  | Extract<
      HostQueryFailure,
      { kind: "no-ssh-key" | "unverified" | "ssh-failed" }
    >
  | { kind: "not-found" };

/** A file's name in the destination dir: one plain segment the remote shell reads verbatim. */
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/** The remote shell reads every path verbatim: nothing that could quote or expand. */
const SAFE_REMOTE_PATH = /^\/[A-Za-z0-9/._-]+$/;

/**
 * Where `dir` (a declared data dir) and a file `name` in it sit on the box of
 * an install of `compositionId`: the install's data root (`EQUIN_DIR`,
 * `deriveInstall`) joined with the dir's place under ANY data root
 * (`relativeOf` — `relativeToDataRoot`, injected so this stays pure). Throws
 * on a name or path the remote shell would read.
 */
export function boxDataDirPaths(
  compositionId: string,
  relative: string,
  name: string,
): { dir: string; file: string; runUser: string } {
  if (!SAFE_NAME.test(name) || name.includes("..")) {
    throw new Error(
      `uploadToBoxDataDir: ${JSON.stringify(name)} is not one plain file name`,
    );
  }
  const install = deriveInstall(compositionId);
  const dir = `${install.dataDir}/${relative}`;
  const file = `${dir}/${name}`;
  if (!SAFE_REMOTE_PATH.test(file) || relative.split("/").includes("..")) {
    throw new Error(
      `uploadToBoxDataDir: ${JSON.stringify(file)} holds characters the remote shell would read`,
    );
  }
  return { dir, file, runUser: install.runUser };
}

/**
 * Where an upload lands first: a fresh dir under /var/tmp that `mktemp -d`
 * makes root's, mode 0700. Never the data dir itself: that dir is the run
 * user's, and root writing there (scp, or making the dir with `install -d`)
 * follows a symlink the run user — the app, or an agent's tier-2 window —
 * planted in its place, e.g. `install -d -o svc-<c>` chowning /etc.
 */
export const BOX_UPLOAD_STAGE_ARGV = [
  "mktemp",
  "-d",
  "/var/tmp/equin-upload.XXXXXXXXXX",
];
const STAGE_PATH = /^\/var\/tmp\/equin-upload\.[A-Za-z0-9]{10}$/;

/**
 * The delivery, run by root's shell from stdin with argv `<stage> <dir>
 * <name> <run user>`: root opens only the staged file (in its own 0700 dir);
 * the RUN USER makes the dir (umask 027: 0750, as converge makes its data
 * dir) and writes the file beside its name, renamed in place, so the service
 * can read and remove it. The stage is removed either way.
 */
export const BOX_DELIVER_SH = `set -uo pipefail
stage="$1"; dir="$2"; name="$3"; run_user="$4"
runuser -u "$run_user" -- bash -c 'set -eu; umask 027; mkdir -p -- "$1"; cat > "$1/.$2.partial"; mv -f -- "$1/.$2.partial" "$1/$2"' deliver "$dir" "$name" < "$stage/$name"
status=$?
rm -rf -- "$stage"
exit "$status"
`;

/** The argv of the delivery (its script on stdin): every word a checked path or name. */
export function deliverArgv(
  stage: string,
  paths: { dir: string; runUser: string },
  name: string,
): string[] {
  return ["bash", "-s", "--", stage, paths.dir, name, paths.runUser];
}

/**
 * Where an upload goes, resolved for the whole transfer. `ready`'s target
 * carries the DEPLOY key (root on the box: it stages the file and runs the
 * delivery as the run user), as an agent run central holds for this transfer
 * only — never the key's bytes.
 */
export type UploadTarget =
  | { kind: "not-found" }
  | { kind: "no-ssh-key" }
  | { kind: "unverified" }
  | { kind: "this-instance" }
  | { kind: "ready"; target: SshTarget; compositionId: string };

/** The effects an upload needs, injected so the sequence is testable without a box. */
export interface UploadDeps {
  /**
   * Resolve the deployment and run `onResolved` while its target is usable:
   * the deploy key's agent run is open for exactly that call.
   */
  withDeployment: (
    deploymentId: string,
    onResolved: (resolved: UploadTarget) => Promise<BoxUploadAnswer>,
  ) => Promise<BoxUploadAnswer>;
  sshRun: (
    target: SshTarget,
    argv: string[],
    opts?: { stdin?: string },
  ) => Promise<SshRunResult>;
  sshUpload: (
    target: SshTarget,
    localPath: string,
    remotePath: string,
  ) => Promise<SshUploadResult>;
  /** The stand-in arm: copy into THIS instance's own `dir`. */
  copyLocal: (localPath: string, dir: DataDir, name: string) => Promise<void>;
  relativeToDataRoot: (dir: DataDir) => string;
}

function sshFailed(
  result: Extract<SshRunResult, { ok: false }>,
): BoxUploadAnswer {
  return {
    kind: "ssh-failed",
    failure: result.kind,
    message: result.message,
    stderr: result.stderr,
  };
}

export async function uploadOverSsh(
  deps: UploadDeps,
  deploymentId: string,
  dir: DataDir,
  localPath: string,
  name: string,
): Promise<BoxUploadAnswer> {
  return deps.withDeployment(deploymentId, (resolved) =>
    uploadTo(deps, resolved, dir, localPath, name),
  );
}

async function uploadTo(
  deps: UploadDeps,
  resolved: UploadTarget,
  dir: DataDir,
  localPath: string,
  name: string,
): Promise<BoxUploadAnswer> {
  switch (resolved.kind) {
    case "not-found":
    case "no-ssh-key":
    case "unverified":
      return resolved;
    case "this-instance":
      await deps.copyLocal(localPath, dir, name);
      return { kind: "uploaded" };
    case "ready": {
      const paths = boxDataDirPaths(
        resolved.compositionId,
        deps.relativeToDataRoot(dir),
        name,
      );
      const made = await deps.sshRun(resolved.target, BOX_UPLOAD_STAGE_ARGV);
      if (!made.ok) return sshFailed(made);
      const stage = made.stdout.trim();
      if (!STAGE_PATH.test(stage)) {
        throw new Error(
          `uploadToBoxDataDir: mktemp answered ${JSON.stringify(stage)}, not a stage under /var/tmp`,
        );
      }
      const sent = await deps.sshUpload(
        resolved.target,
        localPath,
        `${stage}/${name}`,
      );
      if (!sent.ok) {
        const cleaned = await deps.sshRun(resolved.target, [
          "rm",
          "-rf",
          "--",
          stage,
        ]);
        const failed = sshFailed(sent);
        if (cleaned.ok || failed.kind !== "ssh-failed") return failed;
        return {
          ...failed,
          message: `${failed.message} (and removing the stage ${stage} failed too: ${cleaned.message})`,
        };
      }
      const delivered = await deps.sshRun(
        resolved.target,
        deliverArgv(stage, paths, name),
        { stdin: BOX_DELIVER_SH },
      );
      if (!delivered.ok) return sshFailed(delivered);
      return { kind: "uploaded" };
    }
  }
}
