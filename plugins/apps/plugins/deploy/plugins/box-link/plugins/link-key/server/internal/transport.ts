import { defineHostService } from "@plugins/framework/plugins/server-core/core";
import type { SshTarget } from "@plugins/infra/plugins/ssh/server";
import type { SshTunnelFailureKind } from "@plugins/infra/plugins/ssh/core";

/** One HTTP request to a box gateway's loopback port. */
export interface LinkRequest {
  /**
   * The route's path and query, sent verbatim (`/api/host-only/…`): a
   * consumer's host-only route, not one of this app's endpoint contracts.
   */
  pathAndQuery: string;
  method?: "GET" | "POST";
  /** Already serialized; sent with `content-type: application/json`. */
  jsonBody?: string;
  /** How long the box may take to answer once the forward is up. */
  answerMs: number;
  /** An answer longer than this is not read (`body: null`). */
  maxAnswerBytes?: number;
}

/**
 * What one request over the link answered:
 *
 * - `response` — the gateway answered (`body` null: longer than the cap,
 *   left unread);
 * - `no-answer` — the forward came up but nothing answered: `refused`
 *   (ssh says the port refused the connection: the site is not running),
 *   `timeout` (the answer deadline passed), `closed` (the connection closed
 *   with no answer and ssh said nothing about why);
 * - `ssh-failed` — ssh itself failed (`auth`: the box refused the link key;
 *   `forwarding-refused`: its key line does not permit this port).
 */
export type LinkRequestOutcome =
  | { kind: "response"; status: number; body: string | null }
  | {
      kind: "no-answer";
      reason: "refused" | "timeout" | "closed";
      message: string;
    }
  | {
      kind: "ssh-failed";
      failure: SshTunnelFailureKind;
      message: string;
      stderr: string;
    };

/**
 * How this computer sends one request over the link: an `ssh` child and a
 * local socket, so it needs the computer — the link-key plugin's machine half
 * provides it. A host without the computer provides none, and a request over
 * the link there throws (no real box is linked from a browser host).
 */
export interface LinkTransportImpl {
  request(
    target: SshTarget,
    remotePort: number,
    request: LinkRequest,
  ): Promise<LinkRequestOutcome>;
}

export const LinkTransport = defineHostService<LinkTransportImpl>(
  "deploy.link-key.transport",
);

/**
 * Send one HTTP request to `127.0.0.1:<remotePort>` on the box `target`
 * reaches (the link account, with the link key), over a one-shot forward.
 * The request reaches the install's GATEWAY on its loopback port exactly as
 * a `curl` on the box would: the gateway appends its one proxy hop, so
 * `hostOnly` routes answer it. Never throws for a state of the box or the
 * network — each is an arm of {@link LinkRequestOutcome}.
 */
export function requestOverLink(
  target: SshTarget,
  remotePort: number,
  request: LinkRequest,
): Promise<LinkRequestOutcome> {
  return LinkTransport.get().request(target, remotePort, request);
}
