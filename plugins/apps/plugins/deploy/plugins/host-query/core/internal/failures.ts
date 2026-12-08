import { z } from "zod";
import { SshFailureKindSchema } from "@plugins/infra/plugins/ssh/core";

/**
 * curl's exit codes, the vocabulary a failed request is explained in (kept
 * from when the request was a curl on the box; the link's request maps onto
 * the same codes, so stored failures and consumers read one way).
 */
export const CURL_EXIT = {
  /** Nothing listening on the loopback port: the install is down. */
  couldNotConnect: 7,
  /**
   * The box answered an HTTP error other than 404 (curl's own code for it,
   * kept so both arms speak one vocabulary; a 404 is `route-missing`).
   */
  httpError: 22,
  /** `-m` deadline passed: the box took too long to answer. */
  timedOut: 28,
} as const;

/**
 * What SSH failed with: a one-shot session's kinds (the upload's), plus
 * `disconnected` — the link forward's session dropped mid-request.
 */
export const HostSshFailureKindSchema = z.enum([
  ...SshFailureKindSchema.options,
  "disconnected",
]);

/**
 * Why the box does not let this computer's link in yet — each one fixed by
 * deploying the site once (converge mints the link key, installs the
 * `equin-link` account and permits every site's loopback port on the server):
 *
 * - `no-key` — this computer has no link key for the server yet;
 * - `key-refused` — the box refused the link key (no `equin-link` account
 *   yet, or a key line from another key);
 * - `port-not-permitted` — the account's key line does not permit this
 *   site's loopback port (the site was added after the server's last deploy).
 */
export const LinkNotInstalledCauseSchema = z.enum([
  "no-key",
  "key-refused",
  "port-not-permitted",
]);

/**
 * Every way asking a deployment's box can fail before it answers, as zod arms
 * a consumer spreads beside its own answer's arms — so a host-only read's
 * result is `answer | failure`, never an empty answer:
 *
 * - `no-ssh-key` — the server has no deploy key yet (an upload: it takes root).
 * - `link-not-installed` — the box does not let this computer's link in yet
 *   (see {@link LinkNotInstalledCauseSchema}): deploy the site once.
 * - `unverified` — the server's host key was never pinned: the connection
 *   check has not succeeded once, so the box's identity is unknown.
 * - `ssh-failed` — SSH itself failed (unreachable, host key changed, the
 *   session dropped…).
 * - `request-failed` — SSH worked; the request got no answer (`exitCode` is
 *   the curl code that names why, see {@link CURL_EXIT}; `null` when the
 *   connection closed with none), or the site answered an HTTP error.
 * - `route-missing` — the site answered 404 to the route: the release it runs
 *   does not serve it (deployed before the route existed, or its composition
 *   does not ship the plugin). On the box's own hop nothing else 404s a
 *   host-only route, so this is the site being older than this app's reader.
 * - `unreadable-answer` — the box answered something that is not the answer.
 */
export const HOST_QUERY_FAILURE_ARMS = [
  z.object({ kind: z.literal("no-ssh-key") }).strict(),
  z.object({ kind: z.literal("unverified") }).strict(),
  z
    .object({
      kind: z.literal("link-not-installed"),
      cause: LinkNotInstalledCauseSchema,
      /** What ssh said (empty for `no-key`: nothing was dialed). */
      stderr: z.string(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("ssh-failed"),
      failure: HostSshFailureKindSchema,
      message: z.string(),
      stderr: z.string(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("request-failed"),
      exitCode: z.number().int().nullable(),
      stderr: z.string(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("route-missing"),
      /** The host-only path the site did not serve. */
      path: z.string(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("unreadable-answer"),
      /** Why parsing failed, and the head of what came back. */
      detail: z.string(),
    })
    .strict(),
] as const;

export type HostQueryFailure = z.infer<
  (typeof HOST_QUERY_FAILURE_ARMS)[number]
>;

/** The failure kinds, derived from the arms so the two cannot drift. */
const FAILURE_KINDS: ReadonlySet<string> = new Set(
  HOST_QUERY_FAILURE_ARMS.map((arm) => arm.shape.kind.value),
);

/** Narrow a consumer's `answer | failure` result to its failure arm. */
export function isHostQueryFailure<T extends { kind: string }>(
  result: T | HostQueryFailure,
): result is HostQueryFailure {
  return FAILURE_KINDS.has(result.kind);
}
