import { namespaceClusterSync } from "@plugins/database/core";
/**
 * Resolving `(composition, --server)` into everything both verbs act on, and the
 * ssh plumbing they act through. Split out of the command bodies because
 * `converge` and `ship` must resolve a target the SAME way — every refusal below
 * is one a half-done deploy would otherwise discover on the host.
 *
 * The two transports (HTTP to this checkout's backend for the deployment row,
 * the DB directly for the server + its health row) and the reason they differ
 * are documented on the command declaration, `../index.ts`.
 */
import { gatewayPortSync } from "@plugins/infra/plugins/launcher/plugins/gateway-port/data-dirs";
import { writeFileSync } from "node:fs";
import type { UnreachableFailure } from "@plugins/packages/plugins/unreachable/core";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, or } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import {
  namespaceUrl,
  type Namespace,
} from "@plugins/infra/plugins/namespace/core";
import { checkoutNamespace } from "@plugins/infra/plugins/paths/core";
import { REPO_ROOT } from "@plugins/infra/plugins/paths/plugins/repo-root/core";
import { openShortLivedClient } from "@plugins/database/plugins/admin/server";
import {
  _deployServers,
  withServerDeployAgent,
} from "@plugins/apps/plugins/deploy/plugins/servers/server";
import { serverHealth } from "@plugins/apps/plugins/deploy/plugins/health/server";
import { deployServerIdKind } from "@plugins/apps/plugins/deploy/plugins/servers/core";
import {
  DEFAULT_LOOPBACK_PORT,
  createDeployment,
  deriveInstall,
  listDeployments,
  failureLines,
  type Deployment,
  type DeployFault,
  type DeployRemedy,
  type InstallLayout,
} from "@plugins/apps/plugins/deploy/plugins/deployments/core";
import {
  sshRun,
  sshUpload,
  type SshCredential,
  type SshFailure,
  type SshTarget,
} from "@plugins/infra/plugins/ssh/server";
import { isPlatformTag, type PlatformTag } from "@plugins/release/core";
import { assertCompositionName } from "@plugins/plugin-meta/plugins/composition/core";
import { callEndpoint } from "@plugins/infra/plugins/endpoints/server";
import { provideHostServicesUnbooted } from "@plugins/framework/plugins/server-core/core";
import { SecretStore } from "@plugins/infra/plugins/secrets/server";
import { centralSecretStoreFor } from "@plugins/infra/plugins/secrets/machine";
import { EndpointError } from "@plugins/infra/plugins/endpoints/core";
import {
  lockedScriptCommand,
  needsRootMessage,
  refusedAsNotRoot,
} from "./locked-script";

// ── Budgets ───────────────────────────────────────────────────────────────────
//
// `sshRun`'s 15s default is a reachability probe's budget. Each of these is a
// bound on a DIFFERENT external wait, so they are separate constants rather
// than one shared "ssh timeout": the dial itself stays tightly bounded inside
// the ssh primitive regardless, so a dead host still fails fast under any of
// them.

/** A single short remote command (mkdir, readlink, curl one URL). */
export const SSH_SHORT_MS = 30_000;
/** The whole converge script: `apt-get update` + a Caddy install on a cold box. */
export const CONVERGE_MS = 15 * 60_000;
/** One ~100MB+ bundle over a domestic uplink. */
export const UPLOAD_MS = 30 * 60_000;
/**
 * The activate script, INCLUDING the health gate below — so this must exceed
 * `READY_ATTEMPTS × READY_INTERVAL_SEC` (a bundle's first run extracts ~200MB
 * and initdb's a Postgres cluster) plus `SETTLE_DEADLINE_SEC`, or the ssh
 * deadline would kill the script mid-gate, i.e. after the flip and before the
 * revert.
 */
export const ACTIVATE_MS = 20 * 60_000;
/**
 * The restart script: a `systemctl restart` plus the same health gate, so the
 * same bound as {@link ACTIVATE_MS} — the gate's ready window and settle
 * deadline, which a restarted process re-runs from a cold boot.
 */
export const RESTART_MS = ACTIVATE_MS;

/**
 * What a verb's deploy-key agent run may hold beyond its own SSH budgets: the
 * refusals, the HTTP calls to this checkout's backend and the edge purge that
 * run while it is open. The run's life is the verb's budgets plus this
 * (central caps it at two hours); an exit before the end ends it at once.
 */
export const DEPLOY_AGENT_MARGIN_MS = 15 * 60_000;

/** Health-gate bound: attempts × interval is the whole "not up yet" window. */
export const READY_ATTEMPTS = 150;
export const READY_INTERVAL_SEC = 4;

/**
 * Settle-gate bound: how long after ready the shipped process has to report
 * its boot settled (a healthy backend settles 4–20 s after ready — boot
 * journal, 2026-11-08; the local build's bound is 60–180 s). Only decides what
 * to say when the event has not come — see `SETTLE_GATE_SH`.
 */
export const SETTLE_DEADLINE_SEC = 180;
export const SETTLE_INTERVAL_SEC = 1;
/** How long the shipped process may go unanswered before the gate calls it gone. */
export const SETTLE_SILENCE_SEC = 30;

/**
 * A named refusal: the user's problem, stated once, with no stack trace. Every
 * guard in this file exits through here, so "the command refused" and "the
 * command crashed" stay visibly different things.
 *
 * `remedy` is where the fix is when it is somewhere in the app (connect an
 * account): printed as its own line (`failureLines`), which the Deploy app
 * reads back onto the run and draws as the action itself.
 *
 * `dial` is the SSH dial that never reached the box (`SshFailure.dial`), so
 * the run's failure folds under the internet cause while this computer is
 * offline; null for every refusal that is not a failed dial.
 */
export function refuse(
  message: string,
  remedy: DeployRemedy | null = null,
  dial: UnreachableFailure | null = null,
): never {
  for (const line of failureLines({
    kind: "refusal",
    message,
    remedy,
    dial,
  })) {
    console.error(line);
  }
  process.exit(1);
}

/**
 * Equin's own script or command broke on the box: it connected, ran, and
 * exited non-zero. Not the user's to fix — a bug in what this CLI generated
 * (drun-1796476448-mvc49e: a converge script whose `runuser`'d `find` could
 * not return to /root). Printed as a refusal sentence plus a fault line
 * (`failureLines`), which the Deploy app reads back as a run verdict AND files
 * as a report, deduped per deployment and `fault.step`.
 */
export function breakOnBox(message: string, fault: DeployFault): never {
  for (const line of failureLines({ kind: "fault", message, fault })) {
    console.error(line);
  }
  process.exit(1);
}

/**
 * Exit on a failed SSH operation, its kind deciding whose failure it is. The
 * switch is exhaustive, so a new `SshFailureKind` cannot compile until it says
 * which: only `command-failed` — connected, authenticated, and OUR command
 * said no — is equin's; a host that does not resolve, answer or accept the key
 * is the user's (or the network's) to fix.
 *
 * `step` names the operation stably (it is the fault report's dedup key, so
 * never a path or id that changes per run); `what` is the sentence's subject.
 */
export function sshFailed(
  target: DeployTarget,
  failure: SshFailure,
  opts: { step: string; what: string; note?: string },
): never {
  const note = opts.note === undefined ? "" : `\n${opts.note}`;
  const sentence =
    `${opts.what} failed on ${target.server.name} (${failure.kind}): ` +
    failure.message;
  switch (failure.kind) {
    case "command-failed":
      // The box's own words go to the transcript as they came, then the
      // verdict; the fault line carries them again for the report.
      if (failure.stderr !== "") console.error(failure.stderr.trimEnd());
      return breakOnBox(`${sentence}${note}`, {
        step: opts.step,
        output: failure.stderr,
      });
    case "dns":
    case "unreachable":
    case "timeout":
    case "auth":
    case "host-key-mismatch":
    case "unknown":
      return refuse(
        `${sentence}\n${failure.stderr}${note}`,
        null,
        failure.dial,
      );
  }
}

// ── Which namespace this command acts on ──────────────────────────────────────
//
// The CHECKOUT's own namespace, minted from git — not a runtime namespace. This
// is a CLI process: it declares no runtime namespace, and the value it wants is
// "which app does the checkout I was invoked from own", which is exactly what
// `checkoutNamespace` answers. It used to read the environment, which answered
// the main namespace from every worktree — so a deploy launched from a worktree read
// main's deployment rows and main's server registry.
//
// Memoized because it costs one `git` spawn and is asked on every endpoint call.
let namespacePromise: Promise<Namespace> | undefined;
export function deployNamespace(): Promise<Namespace> {
  namespacePromise ??= checkoutNamespace(REPO_ROOT);
  return namespacePromise;
}

// ── Resolution ────────────────────────────────────────────────────────────────

type ServerRow = typeof _deployServers.$inferSelect;

/** Everything both verbs need, resolved once, with every refusal already made. */
export interface DeployTarget {
  deployment: Deployment;
  server: ServerRow;
  /** DISCOVERED by the health probe — never a flag, never a stored field. */
  platform: PlatformTag;
  install: InstallLayout;
  /**
   * The deploy key, as central's ssh-agent run holding it for this invocation
   * (`withServerDeployAgent`) — never its bytes: `deploy-ssh` is sealed.
   */
  credential: SshCredential;
  /** TOFU-pinned `known_hosts` line from the last successful probe. */
  knownHostsLine: string;
}

/** One short-lived pool against this namespace's DB, released in `finally`. */
export async function withDb<T>(
  fn: (db: NodePgDatabase) => Promise<T>,
): Promise<T> {
  const ns = await deployNamespace();
  const pool = await openShortLivedClient(namespaceClusterSync(ns), ns);
  try {
    return await fn(drizzle(pool));
  } finally {
    await pool.end();
  }
}

/** This checkout's own backend, through the gateway. */
async function backendBase(): Promise<string> {
  return namespaceUrl(await deployNamespace(), "", gatewayPortSync());
}

/**
 * One request to this namespace's backend (`callEndpoint`, so the method, path,
 * body and answer come off the contract). A non-2xx carries the server's own
 * message through verbatim — those messages (unknown composition, duplicate
 * deployment, port taken) are the validation this transport exists to keep as
 * the single writer.
 */
export async function toBackend<T>(
  send: (origin: string) => Promise<T>,
): Promise<T> {
  const origin = await backendBase();
  try {
    return await send(origin);
  } catch (err) {
    if (err instanceof TypeError) {
      return refuse(
        `cannot reach ${origin} — the "${await deployNamespace()}" backend is not serving. ` +
          `Run \`./equin build\` first; deploy reads its deployment records from it.`,
      );
    }
    if (err instanceof EndpointError) return refuse(err.message);
    throw err;
  }
}

/**
 * The deployment row for `(composition, server)`, created with defaults when
 * absent — via the endpoint, so the composition name is validated and the two
 * unique constraints are enforced by the DB that owns them.
 */
async function ensureDeployment(
  compositionId: string,
  serverId: string,
): Promise<Deployment> {
  const existing = (
    await toBackend((origin) => callEndpoint(listDeployments, {}, { origin }))
  ).find((d) => d.compositionId === compositionId && d.serverId === serverId);
  if (existing) return existing;

  console.log(
    `  • no deployment for "${compositionId}" on this server — creating one ` +
      `(no hostnames, loopback port ${DEFAULT_LOOPBACK_PORT})`,
  );
  return toBackend((origin) =>
    callEndpoint(
      createDeployment,
      {},
      { origin, body: { compositionId, serverId } },
    ),
  );
}

/**
 * Resolve `--server` to one registered server. Documented as an id because that
 * is the identity, but a NAME is accepted too: nobody types an `srv-…` id.
 * Ambiguity is a refusal, never a silent first-match.
 */
async function resolveServer(
  db: NodePgDatabase,
  ref: string,
): Promise<ServerRow> {
  const rows = await db
    .select()
    .from(_deployServers)
    .where(
      or(
        eq(_deployServers.id, deployServerIdKind.key(ref)),
        eq(_deployServers.name, ref),
      ),
    );
  if (rows.length === 1) return rows[0]!;
  if (rows.length > 1) {
    refuse(
      `"${ref}" matches ${rows.length} servers (${rows.map((r) => r.id).join(", ")}) — pass the id.`,
    );
  }
  const all = await db.select().from(_deployServers);
  refuse(
    all.length === 0
      ? `no servers are registered in the "${await deployNamespace()}" namespace. Add one in the Deploy app first.`
      : `no server matches "${ref}". Registered: ${all
          .map((r) => `${r.name} (${r.id})`)
          .join(", ")}`,
  );
}

/**
 * The platform, read off the server's health row — the four states of
 * `(ok, platform)` become four distinct refusals rather than one null check.
 * "Never probed" is a real state: it means we have never reached this box.
 */
function requirePlatform(
  server: ServerRow,
  health: typeof serverHealth.table.$inferSelect | undefined,
): PlatformTag {
  if (!health) {
    refuse(
      `server "${server.name}" has never been verified — run "Verify connection" on it in ` +
        `the Deploy app first. The platform a deploy needs is discovered by that probe.`,
    );
  }
  if (!health.ok) {
    refuse(
      `server "${server.name}" failed its last reachability check ` +
        `(${health.failureKind ?? "unknown"}: ${health.failureMessage ?? "no message"}). ` +
        `Fix it and run "Verify connection" again.`,
    );
  }
  if (health.platform === null) {
    refuse(
      `server "${server.name}" is reachable but reported a platform no release targets. ` +
        `Deploy supports only the platforms a bundle can be built for.`,
    );
  }
  if (!isPlatformTag(health.platform)) {
    refuse(
      `server "${server.name}" has an unrecognised recorded platform "${health.platform}" — ` +
        `run "Verify connection" again to refresh it.`,
    );
  }
  return health.platform;
}

/**
 * Resolve `(composition, --server)` and run `fn` with the deploy key held by
 * central's ssh-agent for the whole invocation: the agent run opens once the
 * refusals that need no key have passed, and ends when `fn` settles — or, on
 * a refusal's `process.exit`, at the process's exit (`withSecretAgent`). Its
 * life is `ttlMs` at most, sized by each verb from its own SSH budgets.
 *
 * The key is opened as this checkout's namespace: main's for the Deploy app's
 * deploys (the deployments plugin spawns this CLI in main's checkout), the
 * worktree's own overlay key elsewhere — main's key is refused to a worktree.
 */
export async function withTarget<T>(
  opts: {
    composition: string;
    serverRef: string;
    verb: "converge" | "ship" | "restart" | "maintain";
    ttlMs: number;
  },
  fn: (target: DeployTarget) => Promise<T>,
): Promise<T> {
  // The composition name becomes a unix user, a path segment, a systemd
  // instance and part of every remote path this file interpolates into a shell
  // script — so its shape is asserted with the canonical helper BEFORE it is
  // used anywhere, not trusted because a config held it.
  try {
    assertCompositionName(opts.composition);
  } catch (err) {
    refuse(err instanceof Error ? err.message : String(err));
  }

  const { server, health } = await withDb(async (db) => {
    const found = await resolveServer(db, opts.serverRef);
    const [row] = await db
      .select()
      .from(serverHealth.table)
      .where(eq(serverHealth.table.serverId, found.id));
    return { server: found, health: row };
  });

  const platform = requirePlatform(server, health);
  // A pin is what makes "this key reached THIS host" a fact; a successful probe
  // always learns one, so a missing pin is a state to fix, not to fall back on.
  if (health?.hostKeyLine == null) {
    refuse(
      `server "${server.name}" has no pinned SSH host key — run "Verify connection" again. ` +
        `Deploy will not connect with trust-on-first-use.`,
    );
  }

  // A CLI process boots no graph: it names the host service the key is used
  // through itself — the secrets store, central's — and, having no runtime
  // namespace, the namespace it acts as: the checkout's, whose layer holds the
  // key of a server added in this worktree (`deploy-ssh` is instance-scoped).
  provideHostServicesUnbooted([
    SecretStore.provide(centralSecretStoreFor(await deployNamespace())),
  ]);
  const knownHostsLine = health.hostKeyLine;
  const run = await withServerDeployAgent(
    server.id,
    {
      purpose: `./equin deploy ${opts.verb} ${opts.composition} --server ${server.name}`,
      ttlMs: opts.ttlMs,
    },
    async (credential) => {
      const deployment = await ensureDeployment(opts.composition, server.id);
      return fn({
        deployment,
        server,
        platform,
        install: deriveInstall(opts.composition),
        credential,
        knownHostsLine,
      });
    },
  );
  if (run.kind === "no-key") {
    return refuse(
      `no SSH key is configured for server "${server.name}" — generate one in the Deploy app first.`,
    );
  }
  return run.value;
}

/** An `SshTarget` for this deployment, with the budget for ONE operation. */
export function sshTargetFor(
  target: DeployTarget,
  timeoutMs: number,
): SshTarget {
  return {
    host: target.server.host,
    port: target.server.port,
    user: target.server.sshUser,
    ...target.credential,
    hostKey: { mode: "pinned", knownHostsLine: target.knownHostsLine },
    timeoutMs,
  };
}

/**
 * Run one remote command, refusing with OpenSSH's own diagnostic on failure.
 * Returns stdout so callers can read a value (`readlink`, `curl`) off it.
 */
export async function remote(
  target: DeployTarget,
  command: string[],
  opts: { timeoutMs: number; what: string; step: string },
): Promise<string> {
  const result = await sshRun(sshTargetFor(target, opts.timeoutMs), command);
  if (!result.ok) {
    sshFailed(target, result, { step: opts.step, what: opts.what });
  }
  return result.stdout;
}

/**
 * Upload a generated script to `/tmp` and run it with `bash`, under the box's
 * deploy lock. Answers the script's stdout.
 *
 * The script is left on the box deliberately: it is overwritten by the next
 * converge/ship (so it cannot go stale), `/tmp` is transient, and after a
 * failure it is the exact thing an operator wants to read. A cleanup pass would
 * have to either swallow its own failure or mask the real one.
 */
export async function runScript(
  target: DeployTarget,
  opts: {
    script: string;
    remoteName: string;
    timeoutMs: number;
    what: string;
    /**
     * Fed to the remote script's stdin — the one channel for a deploy secret
     * (converge's approved env): never in argv, never in the uploaded script.
     */
    stdin?: string;
    /**
     * Runs once the SSH session has ended, whatever it answered — before a
     * failure exits. For what must follow the script on both paths: the edge
     * purge, since a failed gate has still served (and reverted) pages.
     * `seenToEnd` is false when the session was lost (timeout, disconnect)
     * rather than the script exiting: the script may still be running on the
     * host, so what follows it is not yet final.
     */
    afterRun?: (outcome: { seenToEnd: boolean }) => Promise<void>;
    /**
     * The exit status by which the script says "the box refused" (its own
     * words already printed) — a refusal, not a deploy-script fault: what
     * failed is the box's or the network's, not equin's script.
     */
    refusalExit?: number;
    /** Added to a failure's message: what may still be going on, on the box. */
    note?: string;
  },
): Promise<string> {
  const localPath = join(tmpdir(), opts.remoteName);
  writeFileSync(localPath, opts.script, { mode: 0o700 });
  const remotePath = `/tmp/${opts.remoteName}`;

  const upload = await sshUpload(
    sshTargetFor(target, SSH_SHORT_MS),
    localPath,
    remotePath,
  );
  if (!upload.ok) {
    sshFailed(target, upload, {
      step: `upload-${opts.what}-script`,
      what: `uploading the ${opts.what} script`,
    });
  }

  const result = await sshRun(
    sshTargetFor(target, opts.timeoutMs),
    // As root, under the box's deploy lock: one deploy script at a time, and
    // never beside the weekly reboot, which takes the same lock (apps/deploy/
    // box-os BOX_DEPLOY_LOCK). Every script runs here, so none can skip either.
    lockedScriptCommand(remotePath),
    opts.stdin !== undefined ? { stdin: opts.stdin } : undefined,
  );
  // Both scripts send ALL their progress to stderr (`exec 1>&2`), because
  // `sshRun`'s FAILURE result carries stderr only — on stdout the record of
  // what ran would be dropped on exactly the path where it matters most.
  if (opts.afterRun !== undefined) {
    await opts.afterRun({
      seenToEnd: result.ok || result.kind === "command-failed",
    });
  }
  if (result.ok) {
    if (result.stderr !== "") console.log(result.stderr.trimEnd());
    // A script's stdout is its answer to the CLI (maintain's outcome line);
    // every other script writes nothing there.
    return result.stdout;
  }
  // The login user is not root: the server's setup, not our script — so a
  // refusal, never a deploy-script fault (locked-script.ts).
  if (refusedAsNotRoot(result)) {
    refuse(needsRootMessage(opts.what, target.server.sshUser));
  }
  if (
    opts.refusalExit !== undefined &&
    result.kind === "command-failed" &&
    result.exitCode === opts.refusalExit
  ) {
    const said = result.stderr.trimEnd().split("\n");
    console.error(said.slice(0, -1).join("\n"));
    refuse(said.at(-1) ?? `${opts.what} refused on ${target.server.name}`);
  }
  sshFailed(target, result, {
    step: `${opts.what}-script`,
    what: opts.what,
    note: `(the script is left at ${remotePath} on the host)${opts.note === undefined ? "" : `\n${opts.note}`}`,
  });
}
