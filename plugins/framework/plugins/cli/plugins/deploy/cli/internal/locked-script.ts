/**
 * How `runScript` starts a deploy script on the box: as root, under the box's
 * deploy lock.
 *
 * Every deploy script (converge, ship's activate, restart) needs root, and the
 * lock lives in root's `/run` (`BOX_DEPLOY_LOCK`). A login user that is not
 * root would otherwise meet `flock`'s "Permission denied" on the lock file —
 * a message that names neither root nor the server's sshUser. So the one
 * command every locked script goes through asks first: not root → it prints
 * {@link NEEDS_ROOT_MARK} and exits {@link NEEDS_ROOT_EXIT} before `flock`
 * runs, and `runScript` refuses with {@link needsRootMessage} — a refusal
 * (the server's setup, the user's to fix), never a deploy-script fault.
 *
 * No flaw: running as root is a fact of the box, only the box can tell it.
 */
import { BOX_DEPLOY_LOCK } from "@plugins/apps/plugins/deploy/plugins/box-os/core";
import type { SshFailure } from "@plugins/infra/plugins/ssh/server";
import { sq } from "./converge-script";

/** The exit status of the root check — distinct from every script's own. */
export const NEEDS_ROOT_EXIT = 86;
/** What the root check prints on the box, before the login user's name. */
export const NEEDS_ROOT_MARK = "equin-deploy: needs root, logged in as";

/**
 * The remote command: the root check, then the script under the deploy lock.
 * One argv word, read by the login shell (OpenSSH joins argv with spaces).
 * `flock -o`: the lock stays with flock itself, so a process the script leaves
 * running (a service it started) never holds it.
 */
export function lockedScriptCommand(remotePath: string): string[] {
  return [
    `[ "$(id -u)" = 0 ] || { echo "${NEEDS_ROOT_MARK} $(id -un)" >&2; exit ${NEEDS_ROOT_EXIT}; }; ` +
      `exec flock -o ${sq(BOX_DEPLOY_LOCK)} bash ${sq(remotePath)}`,
  ];
}

/** Whether a failed run is the root check refusing, not the script failing. */
export function refusedAsNotRoot(failure: SshFailure): boolean {
  return (
    failure.kind === "command-failed" &&
    failure.exitCode === NEEDS_ROOT_EXIT &&
    failure.stderr.split("\n").some((line) => line.startsWith(NEEDS_ROOT_MARK))
  );
}

/** The refusal `runScript` exits with when the login user is not root. */
export function needsRootMessage(what: string, sshUser: string): string {
  return `${what} needs root; the server's sshUser is ${sshUser}`;
}
