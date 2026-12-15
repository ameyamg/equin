import type { UnreachableFailure } from "@plugins/packages/plugins/unreachable/core";
import type { SshFailureKind } from "../../core";

/**
 * What the session authenticates with — exactly ONE identity either way, so
 * `IdentitiesOnly` still proves which key reached the host:
 *
 * - `privateKey` — an OpenSSH-format private key the caller holds (the inspect
 *   key, the link key). Written 0600 into the session's mkdtemp dir, removed
 *   on dispose. The machine's own agent is never consulted
 *   (`IdentityAgent=none`).
 * - `agent` — a key the caller never holds: an ssh-agent's socket (central's
 *   run for a sealed key, `withSecretAgent` in infra/secrets) and the PUBLIC
 *   half of the one key to use from it. The public line is written into the
 *   scratch dir as the `IdentityFile`, and `IdentityAgent` names that socket
 *   alone, so ssh signs through the agent with that key and no other.
 */
export type SshCredential =
  | { privateKey: string; agent?: never }
  | {
      agent: { socketPath: string; publicKey: string };
      privateKey?: never;
    };

/** Where and as whom to connect, and how the host's key is judged — no credential. */
export interface SshEndpoint {
  host: string;
  port: number;
  user: string;
  /**
   * Host-key policy. There is deliberately no "off": an unverified host is never
   * a successful connection. `learn` is trust-on-first-use and returns the line
   * it learned so the caller can pin it; `pinned` requires an exact match.
   */
  hostKey: { mode: "pinned"; knownHostsLine: string } | { mode: "learn" };
  /** Hard wall-clock ceiling for the whole attempt. Default 15_000. */
  timeoutMs?: number;
}

/** Where and as whom to connect, and with what identity. */
export type SshTarget = SshEndpoint & SshCredential;

/**
 * The failure member of EVERY hermetic SSH operation, named once and shared by
 * `SshRunResult` / `SshUploadResult`.
 *
 * A discriminated result, not a throw: every listed failure is an expected,
 * actionable state of a remote host the user is still setting up — the caller
 * renders it, it is not an exception. Failure can never be mistaken for an
 * empty success, because the two shapes differ.
 */
export interface SshFailure {
  ok: false;
  kind: SshFailureKind;
  /** One-line, human-readable summary safe to show in the UI. */
  message: string;
  /** OpenSSH's own diagnostic text, verbatim. Never contains key material. */
  stderr: string;
  /** `null` when the child was killed by a signal (incl. our own deadline). */
  exitCode: number | null;
  /**
   * The dial that never reached the host (`dns` / `unreachable`: the name did
   * not resolve, no route, nothing listening), as a caller keeps it — so a
   * health row can fold it under the internet cause; `null` for every other
   * failure (the host was reached, or may have been). Not told to the
   * internet monitor here (a CLI process has none): the backend that keeps it
   * calls infra/health/internet's `noteUnreachable`.
   */
  dial: UnreachableFailure | null;
}

/**
 * The outcome of one `sshRun`.
 *
 * `learnedHostKey` is non-null only under `hostKey.mode === "learn"` on a
 * successful connection — it is the `known_hosts` line to persist and pin.
 */
export type SshRunResult =
  | { ok: true; stdout: string; stderr: string; learnedHostKey: string | null }
  | SshFailure;

/**
 * The outcome of one `sshUpload`. Deliberately carries no `stdout`: `scp` says
 * nothing on success (its progress meter is suppressed off a TTY), so a stdout
 * field would only ever be an empty string inviting a caller to read meaning
 * into it. `learnedHostKey` behaves exactly as in {@link SshRunResult}.
 */
export type SshUploadResult =
  { ok: true; learnedHostKey: string | null } | SshFailure;
