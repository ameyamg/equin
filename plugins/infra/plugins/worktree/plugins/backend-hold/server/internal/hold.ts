// Backend down before its data.
//
// Every backend serves one namespace against the database named by it. Dropping
// or replacing that database while the backend runs cuts its sessions
// (`DROP DATABASE … WITH (FORCE)`) and leaves it serving against nothing — it
// exits 1 and files a backend-exit report, or answers requests with errors —
// and a request arriving mid-replace cold-starts a fresh one onto the database
// being destroyed (report-1794167098-q99s8d: a composition reset did exactly
// this). So whatever destroys a namespace's data first stops its backend and
// HOLDS it down through the gateway (`POST /gateway/worktrees/<ns>/stop?hold=1`,
// `gateway/CLAUDE.md`), and only then touches the data. The `HeldBackend` this
// answers is what `database/admin`'s drop takes, so the order is not a
// convention a caller can forget.

import type { HeldBackend } from "@plugins/infra/plugins/worktree/plugins/backend-hold/core";
import { z } from "zod";
import type { Namespace } from "@plugins/infra/plugins/namespace/core";
import { gatewayOriginFor } from "@plugins/infra/plugins/launcher/plugins/gateway-port/core";
import { awakeTimeoutSignal } from "@plugins/packages/plugins/deadline/core";

/** The gateway refused, or did not confirm, the hold — nothing was touched. */
export class BackendHoldError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BackendHoldError";
  }
}

/** How long a deploy start may take to answer (the gateway waits for its boot). */
const RESTART_BOUND_MS = 180_000;

const gatewayWorktreeUrl = (
  ns: Namespace,
  port: number,
  action: "stop" | "restart",
) =>
  `${gatewayOriginFor(port)}/gateway/worktrees/${encodeURIComponent(ns)}/${action}`;

// The only place a `HeldBackend` is built: after the gateway confirmed there is
// no backend to hold, or that it holds this one.
const held = (namespace: Namespace, gatewayPort: number) =>
  ({ namespace, gatewayPort }) as HeldBackend;

const HeldStatus = z.object({ held: z.boolean().optional() });

/**
 * Stop the namespace's backend and HOLD it down: the gateway answers traffic
 * with "held" instead of cold-starting a backend, until a deploy start
 * (`startBackend`, `./equin build`) releases it — or the namespace is
 * deregistered (its spec removed), which ends it for good.
 *
 * Throws `BackendHoldError` unless the gateway confirms the hold: a gateway
 * that predates `?hold=1` stops the backend but holds nothing, and proceeding
 * on that would reopen the window this closes.
 *
 * Two answers mean nothing can be running, so there is nothing to hold: an
 * unreachable gateway (every backend is its child) and 404 (the namespace is
 * not registered, so the gateway cannot start it).
 *
 * `gatewayPort` is the port of the gateway that runs the backend — so it must
 * be the RIGHT one: an unreachable gateway reads as "no backend runs", and a
 * wrong port would read as that while the backend serves on. A backend passes
 * `servedGatewayPort()`, a CLI process `gatewayPortSync()`
 * (`infra/launcher/gateway-port`).
 *
 * `reason` is required: it is what whoever loads the app meanwhile reads
 * ("Migrating PostgreSQL 18 → 19"), as the gateway's held page and an open
 * tab's notice (`gateway/held_page.go`). It must say what is happening AND,
 * when the hold does not end by itself, how it ends ("… run ./equin build to
 * bring it back"): the page only adds that it reloads once the app is back.
 * Before it was required, the reaper held idle worktrees with no reason, and
 * the gateway's default ("paused while its data is replaced", "back shortly")
 * described a database it was deleting, not replacing.
 */
export async function holdBackendDown(
  ns: Namespace,
  gatewayPort: number,
  opts: { reason: string },
): Promise<HeldBackend> {
  if (opts.reason.trim() === "") {
    throw new BackendHoldError(
      `holding the backend of "${ns}" needs a reason — what whoever loads it meanwhile reads`,
    );
  }
  const query = new URLSearchParams({ hold: "1", reason: opts.reason });
  let resp: Response;
  try {
    resp = await fetch(
      `${gatewayWorktreeUrl(ns, gatewayPort, "stop")}?${query}`,
      {
        method: "POST",
        signal: awakeTimeoutSignal(60_000),
      },
    );
  } catch (err) {
    if (err instanceof TypeError) return held(ns, gatewayPort); // gateway down: no backend runs
    throw err;
  }
  if (resp.status === 404) return held(ns, gatewayPort);
  const body = await resp.text();
  if (!resp.ok) {
    throw new BackendHoldError(
      `could not stop the backend of "${ns}" before destroying its data ` +
        `(gateway ${resp.status}: ${body.trim()}); nothing was touched.`,
    );
  }
  const status = HeldStatus.parse(JSON.parse(body));
  if (status.held !== true) {
    throw new BackendHoldError(
      `the gateway stopped the backend of "${ns}" but did not hold it down ` +
        `(it predates the held stop — main's next deploy updates it); refusing ` +
        `to destroy its data while traffic could boot a backend onto it. ` +
        `Nothing was touched; the backend cold-starts on the next request.`,
    );
  }
  return held(ns, gatewayPort);
}

/**
 * Cold-start a held namespace's backend on its replaced data — a deploy start,
 * which is also what releases the hold. Waits for it to be ready, so a caller's
 * next request reaches the new one. An unreachable gateway or an unregistered
 * namespace starts nothing to wait for (it spawns on first request); any other
 * failure is thrown.
 */
export async function startBackend(backend: HeldBackend): Promise<void> {
  const r = await postRestart(
    backend.namespace,
    backend.gatewayPort,
    "replaced data",
  );
  if (r.kind === "timed-out")
    throw new BackendHoldError(
      `the backend of "${backend.namespace}" did not answer its start on its replaced data within ${Math.round(r.afterMs / 1000)} s.`,
    );
}

/** What a deploy start of a namespace's backend did (`restartBackend`). */
export type BackendRestart =
  /** A backend of this checkout's code booted and took over. */
  | { readonly kind: "restarted" }
  /** No gateway answered: no backend runs, and none was started. */
  | { readonly kind: "gateway-down" }
  /** The gateway has no such namespace (never built): nothing was started. */
  | { readonly kind: "not-registered" }
  /**
   * No answer within the bound: the boot may still be running (a deploy
   * start boots at background priority) and commit later — or not.
   */
  | { readonly kind: "timed-out"; readonly afterMs: number };

/**
 * A deploy start of the namespace's backend on its checkout's current code,
 * without stopping it first: the gateway boots a new backend beside the one
 * serving (or cold-starts one when none runs), swaps to it once it is ready
 * and only then answers — so its boot hooks (the schema layer, as the
 * database's owner) have committed when this returns. What `./equin build`'s
 * restart step does, minus the build. A boot that fails leaves the old
 * backend serving and is thrown (`BackendHoldError`, with the gateway's
 * reason).
 */
export async function restartBackend(
  ns: Namespace,
  gatewayPort: number,
): Promise<BackendRestart> {
  return postRestart(ns, gatewayPort, "current code");
}

async function postRestart(
  ns: Namespace,
  gatewayPort: number,
  onto: string,
): Promise<BackendRestart> {
  let resp: Response;
  try {
    resp = await fetch(gatewayWorktreeUrl(ns, gatewayPort, "restart"), {
      method: "POST",
      signal: awakeTimeoutSignal(RESTART_BOUND_MS),
    });
  } catch (err) {
    if (err instanceof TypeError) return { kind: "gateway-down" }; // spawns on first request
    if (err instanceof DOMException && err.name === "TimeoutError")
      return { kind: "timed-out", afterMs: RESTART_BOUND_MS };
    throw err;
  }
  if (resp.ok) return { kind: "restarted" };
  if (resp.status === 404) return { kind: "not-registered" };
  throw new BackendHoldError(
    `the backend of "${ns}" failed to boot on its ${onto} ` +
      `(gateway ${resp.status}: ${(await resp.text()).trim()}).`,
  );
}
