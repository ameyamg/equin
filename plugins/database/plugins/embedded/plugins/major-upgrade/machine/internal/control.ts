import { z } from "zod";
import { gatewayOriginFor } from "@plugins/infra/plugins/launcher/plugins/gateway-port/core";
import { awakeTimeoutSignal } from "@plugins/packages/plugins/deadline/core";
import {
  asNamespace,
  MAIN_WORKTREE_NAME,
} from "@plugins/infra/plugins/namespace/core";
import {
  holdBackendDown,
  startBackend,
} from "@plugins/infra/plugins/worktree/plugins/backend-hold/server";
import { PG_SERVICE_NAME } from "@plugins/database/plugins/embedded/server";
import { PGBOUNCER_SERVICE_NAME } from "@plugins/database/plugins/pgbouncer/server";
import { forEachLimited } from "./tool";

/**
 * What the window needs from whatever supervises the cluster and the app: hold
 * the backends (so nothing writes, and a page load says why), hold the
 * cluster's services (so the watchdog does not restart what the upgrade
 * stopped), and let both go again. The gateway's (`gatewayControl`) on a
 * desktop; a release host's boot, where nothing runs yet, holds nothing (P6);
 * a test's drives a throwaway cluster.
 */
export interface ClusterControl {
  /**
   * Hold every backend that could reach the cluster, with `reason` on its
   * held page. `onHeld` is told each one AS it is held (before the next), so
   * a hold that fails or a process that dies part-way leaves a record of
   * every backend to restart.
   */
  holdBackends(
    reason: string,
    onHeld: (name: string) => Promise<void>,
  ): Promise<void>;
  /** Start the named backends again (a deploy start, which ends their hold). */
  restartBackends(names: readonly string[]): Promise<void>;
  /** Stand the cluster's services' watchdogs down (the daemons keep running: the upgrade stops them). */
  holdServices(reason: string): Promise<void>;
  /**
   * Start the cluster's services again: the cluster's start script on the
   * cluster the pointer names, then PgBouncer, each watched again. A service
   * that is not held is left as it is.
   */
  releaseServices(): Promise<void>;
}

/** The pinned singleton runtime: never stopped on request (the gateway answers 409). */
const CENTRAL = "central";
const SERVICES = [PG_SERVICE_NAME, PGBOUNCER_SERVICE_NAME] as const;
/** A deploy start boots at background priority; four at once keeps the restart short without a boot storm. */
const RESTART_CONCURRENCY = 4;

const WorktreeList = z.array(z.object({ name: z.string(), state: z.string() }));

/**
 * The gateway on `port` as the window's control (`gateway/CLAUDE.md`,
 * "Service supervision", "?hold=1").
 *
 * Backends held: every one not idle, and main always (it runs the jobs). An
 * idle backend is not held: a request that cold-starts one mid-window boots
 * into a database that is not there yet, and its boot waits that out
 * (`awaitDbReady` treats a missing socket as transient). Holding it would leave
 * it held after the window — only a deploy start ends a hold, and starting
 * every idle worktree is a boot storm. Central is pinned and never held: its
 * connections drop with the old postmaster and reconnect to the new one.
 */
export function gatewayControl(port: number): ClusterControl {
  const origin = gatewayOriginFor(port);
  return {
    async holdBackends(reason, onHeld) {
      const resp = await gatewayFetch(`${origin}/gateway/worktrees`, "GET");
      const list = WorktreeList.parse(JSON.parse(resp));
      const names = list
        .filter(
          (w) =>
            w.name !== CENTRAL &&
            (w.state !== "idle" || w.name === MAIN_WORKTREE_NAME),
        )
        .map((w) => w.name);
      if (!names.includes(MAIN_WORKTREE_NAME))
        names.unshift(MAIN_WORKTREE_NAME);
      for (const name of names) {
        await holdBackendDown(asNamespace(name), port, { reason });
        await onHeld(name);
      }
    },
    async restartBackends(names) {
      // Main first: it runs the jobs, and the app most people look at.
      const ordered = [
        ...names.filter((n) => n === MAIN_WORKTREE_NAME),
        ...names.filter((n) => n !== MAIN_WORKTREE_NAME),
      ];
      await forEachLimited(ordered, RESTART_CONCURRENCY, async (name) => {
        // Holding a held backend keeps its hold: it is how a HeldBackend is
        // had again (after an interrupted window, from the status record).
        const held = await holdBackendDown(asNamespace(name), port, {
          reason: "Starting again on the upgraded PostgreSQL",
        });
        await startBackend(held);
      });
    },
    async holdServices(reason) {
      for (const service of SERVICES) {
        const url = `${origin}/gateway/services/${service}/hold?${new URLSearchParams({ reason })}`;
        await gatewayFetch(url, "POST", { notFound: "skip" });
      }
    },
    async releaseServices() {
      for (const service of SERVICES) {
        await gatewayFetch(
          `${origin}/gateway/services/${service}/release`,
          "POST",
          // 404: not supervised here; 409: not held (already running).
          { notFound: "skip", conflict: "skip" },
        );
      }
    },
  };
}

/** A service start waits for the cluster's start script (bounded by the gateway at 5 min). */
const GATEWAY_CALL_MS = 6 * 60_000;

async function gatewayFetch(
  url: string,
  method: "GET" | "POST",
  skip: { notFound?: "skip"; conflict?: "skip" } = {},
): Promise<string> {
  let resp: Response;
  try {
    resp = await fetch(url, {
      method,
      signal: awakeTimeoutSignal(GATEWAY_CALL_MS),
    });
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error(
        `the gateway does not answer (${url}): a major upgrade holds the cluster's watchdog and the backends through it`,
        { cause: err },
      );
    }
    throw err;
  }
  const body = await resp.text();
  if (resp.ok) return body;
  if (resp.status === 404 && skip.notFound === "skip") return body;
  if (resp.status === 409 && skip.conflict === "skip") return body;
  throw new Error(`gateway ${method} ${url}: ${resp.status} ${body.trim()}`);
}
