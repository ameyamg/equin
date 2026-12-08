import { eq } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { HttpError } from "@plugins/infra/plugins/endpoints/server";
import { REPO_ROOT } from "@plugins/infra/plugins/paths/plugins/repo-root/core";
import { isMain } from "@plugins/infra/plugins/runtime-identity/core";
import {
  countCommitsBehind,
  readRefSha,
} from "@plugins/release/plugins/bundles/server";
import { _deployDeployments } from "@plugins/apps/plugins/deploy/plugins/deployments/server";
import { _deployServers } from "@plugins/apps/plugins/deploy/plugins/servers/server";
import { readRunningCommit } from "@plugins/apps/plugins/deploy/plugins/remote-deploy/server";
import {
  deployRequestIdKind,
  type DeployRequestSource,
  type DeployRequestState,
} from "../../core";
import { deployRequestsDrainJob } from "./drain";
import { _deployRequests } from "./tables";

/** The shared main — what a request's commit must be on, whatever this checkout is. */
const MAIN_REF = "refs/heads/main";

type DeploymentRow = typeof _deployDeployments.$inferSelect;

/**
 * The one deployment of `composition` (on `server`, an id or a name, when
 * given). Ambiguity and absence are refusals naming what exists.
 */
async function resolveDeployment(
  composition: string,
  server: string | undefined,
): Promise<DeploymentRow> {
  const rows = await db
    .select({
      deployment: _deployDeployments,
      serverName: _deployServers.name,
    })
    .from(_deployDeployments)
    .innerJoin(
      _deployServers,
      eq(_deployServers.id, _deployDeployments.serverId),
    )
    .where(eq(_deployDeployments.compositionId, composition));
  const matching =
    server === undefined
      ? rows
      : rows.filter(
          (r) => r.deployment.serverId === server || r.serverName === server,
        );
  const only = matching[0];
  if (only !== undefined && matching.length === 1) return only.deployment;
  if (rows.length === 0) {
    const all = await db
      .select({ compositionId: _deployDeployments.compositionId })
      .from(_deployDeployments);
    throw new HttpError(
      404,
      `"${composition}" is not deployed anywhere. Deployed: ${[...new Set(all.map((r) => r.compositionId))].join(", ") || "nothing"}.`,
    );
  }
  const where = rows.map((r) => `${r.serverName} (${r.deployment.serverId})`);
  throw new HttpError(
    matching.length === 0 ? 404 : 409,
    matching.length === 0
      ? `"${composition}" is not deployed on "${server}". It is deployed on: ${where.join(", ")}.`
      : `"${composition}" is deployed on ${where.length} servers (${where.join(", ")}) — pass --server.`,
  );
}

/** `commit` as a full sha `main` holds (default: main's tip) — a 400 otherwise. */
async function commitOnMain(commit: string | undefined): Promise<string> {
  const mainSha = await readRefSha(MAIN_REF, REPO_ROOT);
  if (commit === undefined) return mainSha;
  let sha: string;
  try {
    sha = await readRefSha(commit, REPO_ROOT);
  } catch (err) {
    throw new HttpError(
      400,
      `"${commit}" is not a commit this repository knows: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if ((await countCommitsBehind(mainSha, sha, REPO_ROOT)) !== 0) {
    throw new HttpError(
      400,
      `${sha.slice(0, 10)} is not on main — only what main holds is deployed. Land it first (\`./equin push\`).`,
    );
  }
  return sha;
}

export type FileOutcome =
  | {
      kind: "live";
      runningSha: string;
      needSha: string;
      hostnames: string[];
    }
  | {
      kind: "filed";
      request: DeployRequestState;
      needSha: string;
      hostnames: string[];
    };

/**
 * File a request that `deployment` run at least `needSha`, unless it already
 * does, and wake the drainer. Shared by the agent route and the window.
 */
export async function fileRequest(opts: {
  deployment: DeploymentRow;
  needSha: string;
  source: DeployRequestSource;
  requestedBy: string | null;
}): Promise<FileOutcome> {
  const { deployment, needSha } = opts;
  const hostnames = deployment.hostnames;
  const running = await readRunningCommit(deployment.id);
  if (
    running.kind === "known" &&
    (await countCommitsBehind(running.sha, needSha, REPO_ROOT)) === 0
  ) {
    return { kind: "live", runningSha: running.sha, needSha, hostnames };
  }
  const id = deployRequestIdKind.mint();
  await db.insert(_deployRequests).values({
    id,
    deploymentId: deployment.id,
    needSha,
    source: opts.source,
    requestedBy: opts.requestedBy,
    status: "pending",
    attempts: 0,
    createdAt: new Date(),
  });
  await deployRequestsDrainJob.enqueue({ deploymentId: deployment.id });
  return {
    kind: "filed",
    request: { id, status: "pending", runId: null, message: null },
    needSha,
    hostnames,
  };
}

/** The agent route's body, resolved and filed. */
export async function fileAgentRequest(body: {
  composition: string;
  server?: string;
  commit?: string;
  conversationId?: string;
}): Promise<FileOutcome> {
  if (!isMain()) {
    // A deploy ships the code of the checkout whose backend runs it: filed
    // here, it would put this worktree's unlanded code on the live site.
    throw new HttpError(
      403,
      "deploy requests are filed on main — a worktree's backend would ship the worktree's own code. `./equin deploy update` asks main.",
    );
  }
  const deployment = await resolveDeployment(body.composition, body.server);
  const needSha = await commitOnMain(body.commit);
  return fileRequest({
    deployment,
    needSha,
    source: "agent",
    requestedBy: body.conversationId ?? null,
  });
}
