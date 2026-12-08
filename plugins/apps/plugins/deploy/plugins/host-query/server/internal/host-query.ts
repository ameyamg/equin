import { servedGatewayPort } from "@plugins/infra/plugins/launcher/plugins/gateway-port/core";
import type { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { createSemaphore } from "@plugins/packages/plugins/semaphore/core";
import { _deployDeployments } from "@plugins/apps/plugins/deploy/plugins/deployments/server";
import { deploymentIdKind } from "@plugins/apps/plugins/deploy/plugins/deployments/core";
import { deployServerIdKind } from "@plugins/apps/plugins/deploy/plugins/servers/core";
import {
  requestOverLink,
  resolveLinkTarget,
} from "@plugins/apps/plugins/deploy/plugins/box-link/plugins/link-key/server";
import { namespaceUrl } from "@plugins/infra/plugins/namespace/core";
import { runtimeNamespace } from "@plugins/infra/plugins/runtime-identity/core";
import { deployHostStandIns } from "./tables";
import {
  CURL_MAX_SECONDS,
  LINK_CONNECT_MS,
  queryOverSsh,
  type DeploymentTarget,
  type HostQueryAnswer,
  type HostQueryOptions,
  type HostWriteOptions,
  type ThisInstanceRequest,
  type ThisInstanceResponse,
  writeOverSsh,
} from "./query-over-ssh";
import { awakeTimeoutSignal } from "@plugins/packages/plugins/deadline/core";

/** SSH sessions to boxes at once, across every reader of every host-only route. */
const SSH_SESSIONS = 2;
/** Shared with `machine/`'s file transfer: every SSH session to a box counts. */
export const sshSessions = createSemaphore(SSH_SESSIONS);

/**
 * Run one SSH session to a box under the shared cap ({@link SSH_SESSIONS} at
 * once, across every reader here and every other plugin's own session): for
 * a plugin that opens its own `sshRun` (as another account) rather than a
 * host-only route.
 */
export function withBoxSshSession<T>(session: () => Promise<T>): Promise<T> {
  return sshSessions.run(session);
}

/**
 * Where a deployment's box is and how this computer reaches its gateway: the
 * box's link account (`equin-link`) with the link key, never the deploy key
 * (root) — a host-only route needs nothing but the loopback port.
 */
export async function resolveDeployment(
  deploymentId: string,
): Promise<DeploymentTarget> {
  const [deployment] = await db
    .select()
    .from(_deployDeployments)
    .where(eq(_deployDeployments.id, deploymentIdKind.key(deploymentId)));
  if (!deployment) return { kind: "not-found" };

  const [standIn] = await db
    .select({ serverId: deployHostStandIns.serverId })
    .from(deployHostStandIns)
    .where(
      eq(
        deployHostStandIns.serverId,
        deployServerIdKind.key(deployment.serverId),
      ),
    );
  if (standIn) return { kind: "this-instance" };

  // Never learns a host key: an unverified server is refused, not trusted.
  // No link key yet means the server was not deployed since the link key
  // existed: never a fallback to the deploy key.
  const link = await resolveLinkTarget(deployment.serverId, {
    timeoutMs: LINK_CONNECT_MS,
  });
  switch (link.kind) {
    case "not-found":
      // FK cascade deletes the deployment with its server, so this is a race.
      return { kind: "not-found" };
    case "no-link-key":
      return { kind: "no-link-key" };
    case "unverified":
      return { kind: "unverified" };
    case "ready":
      return {
        kind: "ready",
        target: link.target,
        loopbackPort: deployment.loopbackPort,
      };
  }
}

/**
 * One request through this instance's own gateway: the one proxy hop
 * `hostOnly` accepts, from the owner (no Origin, no forwarded-for). A GET, or
 * the POST `request` describes.
 */
async function fetchThisInstance(
  path: string,
  request?: ThisInstanceRequest,
): Promise<ThisInstanceResponse> {
  try {
    const res = await fetch(
      namespaceUrl(runtimeNamespace(), path, servedGatewayPort()),
      {
        signal: awakeTimeoutSignal(
          (request?.maxSeconds ?? CURL_MAX_SECONDS) * 1000,
        ),
        ...(request === undefined
          ? {}
          : {
              method: request.method,
              ...(request.body === undefined
                ? {}
                : {
                    body: request.body,
                    headers: { "content-type": "application/json" },
                  }),
            }),
      },
    );
    return { kind: "response", status: res.status, body: await res.text() };
  } catch (err) {
    // Network failure or the deadline: a failed request, named — not thrown.
    if (
      err instanceof TypeError ||
      (err instanceof DOMException && err.name === "TimeoutError")
    )
      return { kind: "unreachable", message: err.message };
    throw err;
  }
}

/**
 * Mark a server's box as THIS instance: a demo's server, whose host-only routes
 * are answered by this instance's own gateway (no SSH), the demo having written
 * that data here. Idempotent.
 */
export async function markServerBoxIsThisInstance(
  serverId: string,
): Promise<void> {
  await db
    .insert(deployHostStandIns)
    .values({ serverId: deployServerIdKind.key(serverId) })
    .onConflictDoNothing();
}

/**
 * The servers whose box is THIS instance (marked with
 * {@link markServerBoxIsThisInstance}): read through this instance's own
 * gateway, never over SSH. The box link reads it to link a demo's stand-in
 * box without a tunnel. Its table is `deploy_host_stand_ins`.
 */
export async function standInServerIds(): Promise<ReadonlySet<string>> {
  const rows = await db
    .select({ serverId: deployHostStandIns.serverId })
    .from(deployHostStandIns);
  return new Set(rows.map((r) => r.serverId));
}

/**
 * Ask a deployment's box one host-only route and parse its answer with
 * `schema`. Resolves the deployment's server and its link target (the
 * `equin-link` account, the link key, the pinned host key — an unverified
 * server is refused, never trusted), then GETs
 * `http://127.0.0.1:<loopbackPort><path>` over a one-shot forward — through
 * the install's gateway, the one hop `hostOnly` accepts. At most two sessions
 * run at once.
 *
 * `path` must be under `/api/host-only/` and hold only what a URL carries
 * verbatim (throws otherwise). The answer is discriminated, never an empty
 * value: the parsed answer, a {@link HostQueryFailure}, or `not-found` for a
 * deployment that no longer exists.
 *
 * `opts.maxAnswerBytes` bounds the answer: reading stops past it and the
 * answer is refused unread (`unreadable-answer`).
 *
 * Reads Postgres (deployment row, server, pinned host key) and the link key
 * on every call: the key may only be read here, when it is used.
 * A server marked with {@link markServerBoxIsThisInstance} is asked through
 * this instance's own gateway instead of over SSH.
 * A live value serving this is therefore a `snapshot` external — the remote
 * answer has no change signal on this side.
 */
export function hostOnlyQueryOverSsh<T>(
  deploymentId: string,
  path: string,
  schema: z.ZodType<T>,
  opts: HostQueryOptions = {},
): Promise<HostQueryAnswer<T>> {
  return sshSessions.run(() =>
    queryOverSsh(
      { resolveDeployment, requestOverLink, fetchThisInstance },
      deploymentId,
      path,
      schema,
      opts,
    ),
  );
}

/**
 * POST one host-only route of a deployment's box — the write sibling of
 * {@link hostOnlyQueryOverSsh}: a POST over the link to the install's gateway
 * on its loopback port, `body` (when not `undefined`) as its JSON body (never
 * in an argv or a process list), the answer parsed with `schema`. Same target
 * resolution, same failure union, same session semaphore, same stand-in arm
 * (a POST to this instance's own gateway). A route's own refusals are arms of
 * its 200 answer.
 *
 * `opts.maxSeconds` (default 10, at most 600) is the answer's deadline for a
 * route whose work grows with a file.
 */
export function hostOnlyWriteOverSsh<T>(
  deploymentId: string,
  path: string,
  body: unknown,
  schema: z.ZodType<T>,
  opts: HostWriteOptions = {},
): Promise<HostQueryAnswer<T>> {
  return sshSessions.run(() =>
    writeOverSsh(
      { resolveDeployment, requestOverLink, fetchThisInstance },
      deploymentId,
      path,
      body,
      schema,
      opts,
    ),
  );
}
