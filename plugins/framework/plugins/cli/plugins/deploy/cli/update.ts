/**
 * `./equin deploy update <composition>` — ask main to have a deployed site run
 * main's code, and wait until it does.
 *
 * For an agent checking its fix on the live site: land it (`./equin push`),
 * then run this. It files a deploy request on MAIN (`apps/deploy/deploy-requests`)
 * — "this site must run at least <commit on main>", default main's tip —
 * which main's drainer folds, with every other request waiting, into ONE
 * `update` run (converge → build → ship, behind the deploy gates and the
 * health gate). Nothing here deploys: the command can name only a commit main
 * already holds, which is why main lets an agent ask (`agentWrite:
 * "deploy-request"`) without a window.
 *
 * Waking: main announces every change of a request on the `deploy_requests`
 * channel, which this process LISTENs to on main's database, and re-reads the
 * row on that same connection; a slow heartbeat re-reads anyway, the same safety net `./equin await main-deploy` keeps.
 *
 * Exit: 0 live · 1 failed / needs approval / refused · 70 still deploying after
 * `--max-wait` (re-run with `--request <id>` to keep waiting).
 */
import type { CliAction } from "@plugins/framework/plugins/cli/core";
import { namespaceClusterSync } from "@plugins/database/core";
import { openShortLivedClient } from "@plugins/database/plugins/admin/server";
import { callEndpoint } from "@plugins/infra/plugins/endpoints/server";
import { EndpointError } from "@plugins/infra/plugins/endpoints/core";
import { gatewayPortSync } from "@plugins/infra/plugins/launcher/plugins/gateway-port/data-dirs";
import { readEnv } from "@plugins/infra/plugins/launcher/plugins/env-names/core";
import {
  MAIN_WORKTREE_NAME,
  namespaceUrl,
  type Namespace,
} from "@plugins/infra/plugins/namespace/core";
import { agentOriginHeaders } from "@plugins/infra/plugins/request-origin/core";
import { awakeClock } from "@plugins/packages/plugins/deadline/core";
import { queryRows } from "@plugins/database/plugins/sql-rows/core";
import {
  DEPLOY_REQUESTS_CHANNEL,
  DeployRequestStateSchema,
  fileDeployRequest,
  type DeployRequestState,
} from "@plugins/apps/plugins/deploy/plugins/deploy-requests/core";

const EXIT = { live: 0, failed: 1, stillRunning: 70 } as const;

/** The safety net under the LISTEN: a re-read even when no notification came. */
const HEARTBEAT_MS = 30_000;

const HEADERS = agentOriginHeaders("equin-deploy-update");

interface Opts {
  server?: string;
  commit?: string;
  request?: string;
  maxWait: string;
}

const run: CliAction<[string], Opts> = async (composition, opts) => {
  // Always main: a deploy ships the code of the checkout whose backend runs
  // it, and only main's code is meant for a live site.
  const ns: Namespace = MAIN_WORKTREE_NAME;
  const origin = namespaceUrl(ns, "", gatewayPortSync());
  const maxWaitMs = Number(opts.maxWait) * 60_000;
  if (!Number.isFinite(maxWaitMs) || maxWaitMs <= 0) {
    console.error(`--max-wait takes minutes, got "${opts.maxWait}".`);
    process.exit(EXIT.failed);
  }

  const call = async <T>(send: () => Promise<T>): Promise<T> => {
    try {
      return await send();
    } catch (err) {
      if (err instanceof TypeError) {
        console.error(`cannot reach ${origin}: is equin running?`);
        process.exit(EXIT.failed);
      }
      if (err instanceof EndpointError) {
        console.error(err.message);
        process.exit(EXIT.failed);
      }
      throw err;
    }
  };

  let requestId: string;
  let hosts: string[] = [];
  if (opts.request !== undefined) {
    requestId = opts.request;
  } else {
    const conversationId = readEnv("CONVERSATION_ID");
    const answer = await call(() =>
      callEndpoint(
        fileDeployRequest,
        {},
        {
          origin,
          headers: HEADERS,
          body: {
            composition,
            ...(opts.server === undefined ? {} : { server: opts.server }),
            ...(opts.commit === undefined ? {} : { commit: opts.commit }),
            ...(conversationId === undefined ? {} : { conversationId }),
          },
        },
      ),
    );
    hosts = answer.hostnames;
    if (answer.kind === "live") {
      console.log(
        `"${composition}" already runs ${answer.runningSha.slice(0, 10)}, which holds ${answer.needSha.slice(0, 10)}.${liveAt(hosts)}`,
      );
      process.exit(EXIT.live);
    }
    requestId = answer.request.id;
    console.log(
      `Asked main to deploy ${answer.needSha.slice(0, 10)} to "${composition}" (${requestId}). Waiting — a build and ship take ~10–20 min.`,
    );
  }

  const pool = await openShortLivedClient(namespaceClusterSync(ns), ns);
  const client = await pool.connect();
  // Read straight from the database the request lives in (the connection
  // that LISTENs): a read is not an endpoint.
  const read = async (): Promise<DeployRequestState> => {
    const [row] = await queryRows(client, {
      sql: 'SELECT id, status, run_id AS "runId", message FROM deploy_requests WHERE id = $1',
      params: [requestId],
      row: DeployRequestStateSchema,
    });
    if (row === undefined) {
      console.error(`no deploy request ${requestId} in ${ns}'s database`);
      process.exit(EXIT.failed);
    }
    return row;
  };
  // A connection lost mid-wait says nothing about the deploy: hand back the
  // resume line, as for a wait that ran out.
  client.on("error", (err) => {
    console.error(
      `Lost the connection to ${ns}'s database (${err.message}); the deploy goes on. Keep waiting: ./equin deploy update ${composition} --request ${requestId}`,
    );
    process.exit(EXIT.stillRunning);
  });
  let wake: () => void = () => {};
  client.on("notification", (msg) => {
    if (msg.payload === requestId) wake();
  });
  await client.query(`LISTEN ${DEPLOY_REQUESTS_CHANNEL}`);

  // Awake time: a laptop asleep mid-deploy does not spend the wait.
  const deadline = awakeClock() + maxWaitMs;
  let last: DeployRequestState | null = null;
  try {
    for (;;) {
      const state = await read();
      if (
        last === null ||
        state.status !== last.status ||
        state.runId !== last.runId
      ) {
        console.log(`  ${describe(state)}`);
      }
      last = state;
      if (state.status === "live") {
        console.log(`[live] ${state.message ?? ""}${liveAt(hosts)}`);
        process.exitCode = EXIT.live;
        return;
      }
      if (state.status === "failed" || state.status === "needs-approval") {
        console.error(
          `[${state.status}] ${state.message ?? ""}\nThe run's transcript is in the Deploy app (site → History${state.runId === null ? "" : `, ${state.runId}`}).`,
        );
        process.exitCode = EXIT.failed;
        return;
      }
      const left = deadline - awakeClock();
      if (left <= 0) {
        console.log(
          `Still ${state.status} after ${opts.maxWait} min. Keep waiting: ./equin deploy update ${composition} --request ${requestId}`,
        );
        process.exitCode = EXIT.stillRunning;
        return;
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, Math.min(HEARTBEAT_MS, left));
        wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
  } finally {
    client.release();
    await pool.end();
  }
};

function describe(s: DeployRequestState): string {
  switch (s.status) {
    case "pending":
      return "waiting for the server (another deploy may be running)";
    case "deploying":
      return `deploying in ${s.runId ?? "a run"}`;
    case "live":
    case "failed":
    case "needs-approval":
      return s.status;
  }
}

function liveAt(hosts: string[]): string {
  return hosts.length === 0
    ? ""
    : ` Check it: ${hosts.map((h) => `https://${h}`).join(" ")}`;
}

export default run;
