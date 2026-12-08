// Agent runs: how a sealed SSH key is USED without leaving central as bytes.
//
// Why (research/2026-11-25-global-box-investigation-access.md §5): the deploy
// key is root on the box. Before this, `/api/secrets/get` handed its bytes to
// main's backend and to `./equin deploy`, which wrote them into a scratch file
// for `ssh -i` — and any same-user process (an agent's scratch script) could
// make the same call. Now a sealed namespace's value has no read at all
// (`layers.ts`, `SealedReadRefusedError`); a run that must sign with it asks
// for an ssh-agent instead:
//
// - open: a 0700 dir of central's own (`services/secret-agents/<runId>`),
//   `ssh-agent -a <dir>/a.sock -t <ttl>` (it daemonizes; its pid is read off
//   its output), then the key into the agent over `ssh-add -`'s STDIN — a pipe,
//   never a file (not `spawnCaptured`, whose stdin is a temp file) — then
//   `ssh-add -L` for the public half the caller pins with `IdentitiesOnly`.
// - close: the opener ends it (SIGTERM the agent: it removes its socket), and
//   the dir goes.
// - bounded: the agent's own `-t` drops the key at the ttl even if central
//   dies, and central's timer ends the run then; central's boot sweeps every
//   run dir a previous central left (its agents killed when they still are
//   ssh-agent processes; with the dir gone nothing can reach one anyway).
// - audited: one line per open and per end in `logs/secret-agents/
//   agent-runs.jsonl` — the caller's namespace claim, the purpose it gave,
//   the namespace and key, never the value.
//
// What this does NOT stop: a process running as the user can still read
// central's encrypted blob and its key (§5's honest limit). It removes the API
// that handed the key out, so no code path — ours or an agent's script — gets
// the bytes by asking.

import { randomBytes } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import {
  exists,
  readdir,
  readFile,
} from "@plugins/packages/plugins/timed-fs/core";
import { runTracked } from "@plugins/infra/plugins/runtime-profiler/core";
import {
  armAwakeDeadline,
  wallNow,
} from "@plugins/packages/plugins/deadline/core";
import { spawnCaptured } from "@plugins/infra/plugins/spawn/core";
import { openOwnedFd } from "@plugins/packages/plugins/owned-fd/core";
import { isProcessAlive } from "@plugins/packages/plugins/process-alive/core";
import { processPath } from "@plugins/packages/plugins/proc-table/core";
import {
  joinAppPath,
  type AppPath,
} from "@plugins/infra/plugins/host-fs/plugins/user-path/core";
import { SECRET_AGENT_MAX_TTL_MS } from "@plugins/infra/plugins/secrets/core";

/** macOS's `sun_path` is 104 bytes, NUL included. */
const SOCKET_PATH_MAX = 103;
/** The socket's name inside its run dir: short, for `sun_path`. */
const SOCKET_NAME = "a.sock";
/** ssh-agent's own pid file in the run dir, read by the boot sweep. */
const PID_NAME = "agent.pid";
/** `ssh-agent` daemonizes at once; `ssh-add` talks to a local socket. */
const AGENT_CMD_TIMEOUT_MS = 10_000;

/** One line of the audit: an open, or how a run ended. Never a value. */
export type AgentRunAudit =
  | {
      event: "open";
      at: number;
      runId: string;
      caller: string | null;
      namespace: string;
      key: string;
      purpose: string;
      expiresAt: number;
    }
  | {
      event: "end";
      at: number;
      runId: string;
      how: "closed" | "expired" | "swept";
    };

export interface OpenedAgentRun {
  runId: string;
  socketPath: string;
  publicKey: string;
  agentPid: number;
  expiresAt: number;
}

interface LiveRun {
  readonly runId: string;
  readonly caller: string | null;
  readonly dir: AppPath;
  readonly socketPath: AppPath;
  readonly agentPid: number;
  readonly timer: ReturnType<typeof setTimeout>;
}

/** A caller tried to close a run it did not open. */
export class AgentRunNotYoursError extends Error {
  override readonly name = "AgentRunNotYoursError";
}

export interface AgentRunsDeps {
  /** Where run dirs live (central: `secretAgentRunsDir`). */
  root: () => Promise<AppPath>;
  /** Record one line; awaited, so a run is not answered before its audit is written. */
  audit: (line: AgentRunAudit) => Promise<void>;
  now?: () => number;
}

/**
 * The run table and its lifecycle. One per central (module default below); a
 * test makes its own over a temp root.
 */
export function createAgentRuns(deps: AgentRunsDeps) {
  // An agent run's life is an expiry (a security bound), so wall time: a
  // machine sleep spends it like any other time.
  const now = deps.now ?? (() => wallNow("expiry"));
  const runs = new Map<string, LiveRun>();

  async function end(run: LiveRun, how: "closed" | "expired"): Promise<void> {
    runs.delete(run.runId);
    clearTimeout(run.timer);
    // The opener may have ended the agent already (its exit hook or signal
    // handler) and the record outlived it until this close or this expiry:
    // the pid is signalled only while it is still THIS agent.
    if (await isOurAgent(run.agentPid, run.socketPath)) killAgent(run.agentPid);
    await rm(run.dir, { recursive: true, force: true });
    await deps.audit({ event: "end", at: now(), runId: run.runId, how });
  }

  return {
    /**
     * Start an agent holding `privateKey` for at most `ttlMs`. The caller
     * (`handlers.ts`) has already judged who may open it and read the value
     * through `getSealedLocal`; the bytes go from here to `ssh-add`'s stdin.
     */
    async open(opts: {
      caller: string | null;
      namespace: string;
      key: string;
      purpose: string;
      ttlMs: number;
      privateKey: string;
    }): Promise<OpenedAgentRun> {
      if (opts.ttlMs <= 0 || opts.ttlMs > SECRET_AGENT_MAX_TTL_MS) {
        throw new Error(
          `[secrets] an agent run lives 1 ms to ${SECRET_AGENT_MAX_TTL_MS} ms; asked for ${opts.ttlMs}.`,
        );
      }
      const runId = `sar-${randomBytes(8).toString("hex")}`;
      const root = await deps.root();
      const dir = joinAppPath(root, runId);
      const socketPath = joinAppPath(dir, SOCKET_NAME);
      if (Buffer.byteLength(socketPath) > SOCKET_PATH_MAX) {
        throw new Error(
          `[secrets] the agent socket path ${socketPath} is longer than ${SOCKET_PATH_MAX} bytes (macOS sun_path) — the data root is too deep for a Unix socket.`,
        );
      }
      // An IdentityAgent value is expanded by ssh (`~`, `%x`, `${VAR}`).
      if (/[%$~\s]/.test(socketPath)) {
        throw new Error(
          `[secrets] the agent socket path ${socketPath} holds a character ssh would expand in IdentityAgent.`,
        );
      }
      await mkdir(root, { recursive: true, mode: 0o700 });
      await mkdir(dir, { mode: 0o700 });
      const ttlSec = Math.ceil(opts.ttlMs / 1000);
      let agentPid: number | null = null;
      try {
        agentPid = await startAgent(socketPath, ttlSec);
        await writeFile(joinAppPath(dir, PID_NAME), String(agentPid), {
          mode: 0o600,
        });
        await addKey(dir, socketPath, opts.privateKey);
        const publicKey = await publicKeyOf(socketPath);
        const expiresAt = now() + ttlSec * 1000;
        const pid = agentPid;
        // Audited before the run exists: an open that cannot be recorded is
        // not handed out (the catch below ends the agent).
        await deps.audit({
          event: "open",
          at: now(),
          runId,
          caller: opts.caller,
          namespace: opts.namespace,
          key: opts.key,
          purpose: opts.purpose,
          expiresAt,
        });
        const run: LiveRun = {
          runId,
          caller: opts.caller,
          dir,
          socketPath,
          agentPid: pid,
          timer: setTimeout(() => {
            const live = runs.get(runId);
            if (live !== undefined)
              void runTracked("secrets.agent-run.expire", () =>
                end(live, "expired"),
              );
          }, ttlSec * 1000),
        };
        runs.set(runId, run);
        return { runId, socketPath, publicKey, agentPid: pid, expiresAt };
      } catch (err) {
        if (agentPid !== null) killAgent(agentPid);
        await rm(dir, { recursive: true, force: true });
        throw err;
      }
    },

    /**
     * End a run. Only its opener (the same caller claim) may; a run that is
     * gone already (expired, or opened by a central that has since restarted)
     * answers `gone`.
     */
    async close(
      caller: string | null,
      runId: string,
    ): Promise<"closed" | "gone"> {
      const run = runs.get(runId);
      if (run === undefined) return "gone";
      if (run.caller !== caller) {
        throw new AgentRunNotYoursError(
          `Secrets: agent run ${runId} was opened by ${run.caller ?? "a caller that named no namespace"}; ${caller ?? "a caller that named no namespace"} may not close it.`,
        );
      }
      await end(run, "closed");
      return "closed";
    },

    /**
     * Central's boot: every run dir left by a previous central goes, its agent
     * killed when the pid still names an ssh-agent (on a host where the pid's
     * executable cannot be read, it is left: the dir — its only way in — is
     * gone, and its `-t` has dropped or will drop the key).
     */
    async sweep(): Promise<number> {
      const root = await deps.root();
      let names: string[];
      try {
        names = await readdir(root);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return 0;
        throw err;
      }
      let swept = 0;
      for (const name of names) {
        if (runs.has(name)) continue;
        const dir = joinAppPath(root, name);
        const pid = await leftoverPid(dir);
        if (
          pid !== null &&
          (await isOurAgent(pid, joinAppPath(dir, SOCKET_NAME)))
        )
          killAgent(pid);
        await rm(dir, { recursive: true, force: true });
        await deps.audit({
          event: "end",
          at: now(),
          runId: name,
          how: "swept",
        });
        swept++;
      }
      return swept;
    },

    /** Open runs, for tests. */
    size: () => runs.size,
  };
}

export type AgentRuns = ReturnType<typeof createAgentRuns>;

/** `ssh-agent -a <socket> -t <sec>`: it forks the agent, prints its pid and exits. */
async function startAgent(socketPath: string, ttlSec: number): Promise<number> {
  const result = await spawnCaptured(
    ["ssh-agent", "-s", "-a", socketPath, "-t", String(ttlSec)],
    { timeoutMs: AGENT_CMD_TIMEOUT_MS, env: agentEnv() },
  );
  if (result.exitCode !== 0) {
    throw new Error(
      `[secrets] ssh-agent did not start (${result.ended}): ${result.stderr.trim()}`,
    );
  }
  const pid = /SSH_AGENT_PID=(\d+)/.exec(result.stdout)?.[1];
  if (pid === undefined) {
    throw new Error(
      `[secrets] ssh-agent started but printed no SSH_AGENT_PID: ${JSON.stringify(result.stdout)}`,
    );
  }
  return Number(pid);
}

/**
 * The key into the agent over `ssh-add -`'s stdin, a pipe: the one spawn here
 * that is not `spawnCaptured`, because its stdin is a temp file and the key
 * must never be on disk. stdout is ignored and stderr goes to a file, so no
 * piped output exists for bun's exit-during-pull race (the
 * `spawn-safety/no-raw-bun-spawn` exemption, `exempt/index.ts`).
 */
async function addKey(
  dir: AppPath,
  socketPath: string,
  privateKey: string,
): Promise<void> {
  const errPath = joinAppPath(dir, "ssh-add.err");
  const err = await openOwnedFd(errPath, "w", 0o600);
  let exitCode: number | null;
  try {
    const child = Bun.spawn(["ssh-add", "-q", "-"], {
      stdin: new TextEncoder().encode(
        privateKey.endsWith("\n") ? privateKey : `${privateKey}\n`,
      ),
      stdout: "ignore",
      stderr: err.fd,
      env: { ...agentEnv(), SSH_AUTH_SOCK: socketPath },
    });
    const disarm = armAwakeDeadline(AGENT_CMD_TIMEOUT_MS, () =>
      child.kill("SIGKILL"),
    );
    try {
      exitCode = await child.exited;
    } finally {
      disarm();
    }
  } finally {
    err.close();
  }
  if (exitCode !== 0) {
    const stderr = (await readFile(errPath, "utf8")).trim();
    throw new Error(
      `[secrets] ssh-add could not load the key into the agent (exit ${exitCode}): ${stderr}`,
    );
  }
}

/** The one key the agent holds, as a public line (`ssh-add -L`). */
async function publicKeyOf(socketPath: string): Promise<string> {
  const result = await spawnCaptured(["ssh-add", "-L"], {
    timeoutMs: AGENT_CMD_TIMEOUT_MS,
    env: { ...agentEnv(), SSH_AUTH_SOCK: socketPath },
  });
  const lines = result.stdout.split("\n").filter((l) => l.trim() !== "");
  if (result.exitCode !== 0 || lines.length !== 1) {
    throw new Error(
      `[secrets] the agent should hold exactly the one key just added; ssh-add -L answered (${result.ended}) ${JSON.stringify(result.stdout)} ${result.stderr.trim()}`,
    );
  }
  return lines[0]!.trim();
}

/** The environment for the ssh tools: this process's, never an inherited agent. */
function agentEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && k !== "SSH_AUTH_SOCK" && k !== "SSH_AGENT_PID") {
      env[k] = v;
    }
  }
  return env;
}

/** SIGTERM an agent (it removes its socket); one already gone is no error. */
function killAgent(pid: number): void {
  if (!isProcessAlive(pid)) return;
  try {
    process.kill(pid, "SIGTERM");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ESRCH") throw err;
  }
}

async function leftoverPid(dir: AppPath): Promise<number | null> {
  try {
    const text = (await readFile(joinAppPath(dir, PID_NAME), "utf8")).trim();
    return /^\d+$/.test(text) ? Number(text) : null;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

/**
 * Is `pid` still the agent serving `socketPath`? A pid alone is not enough:
 * once the agent is gone (ended by its opener's exit hook, a signal, a crash)
 * the number can be reused by any process of the account.
 *
 * - the socket must still exist: ssh-agent unlinks it when it ends on a
 *   signal, so a missing socket means the agent is gone;
 * - on macOS, the pid's executable must be `ssh-agent` (`processPath`); where
 *   it cannot be read (Linux, no reader yet), the socket is the evidence.
 */
async function isOurAgent(pid: number, socketPath: AppPath): Promise<boolean> {
  if (!isProcessAlive(pid)) return false;
  if (!(await exists(socketPath))) return false;
  if (process.platform !== "darwin") return true;
  const path = processPath(pid);
  return path !== null && path.endsWith("/ssh-agent");
}
