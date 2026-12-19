import { joinAppPath } from "@plugins/infra/plugins/host-fs/plugins/user-path/core";
import { readFile } from "@plugins/packages/plugins/timed-fs/core";
import { readyNow } from "@plugins/infra/plugins/deps/deps";
import {
  armAwakeDeadline,
  awakeTimeoutSignal,
} from "@plugins/packages/plugins/deadline/core";
import { requestDep } from "@plugins/infra/plugins/deps/server";
import { chromium } from "@plugins/infra/plugins/safe-fetch/plugins/browser-fetch/deps";
import { PLAYWRIGHT_BUNDLE_EXTERNAL } from "@plugins/infra/plugins/deps/plugins/playwright-browser/deps";
import { bundleDaemon } from "@plugins/infra/plugins/spawn/plugins/daemon/plugins/bundle/server";
import {
  defineFileWatcher,
  type FileWatcher,
} from "@plugins/infra/plugins/file-watcher/server";
import { isRelease, PLUGINS_DIR } from "@plugins/infra/plugins/paths/core";
import { isMain } from "@plugins/infra/plugins/runtime-identity/core";
import {
  defineDaemon,
  type DaemonInstance,
} from "@plugins/infra/plugins/spawn/plugins/daemon/server";
import { serveValue } from "@plugins/network/plugins/live/server";
import { runTracked } from "@plugins/infra/plugins/runtime-profiler/core";
import {
  agentBrowserStatus,
  AgentBrowserHostStatusSchema,
  type AgentBrowserSession,
  type AgentBrowserStatus,
} from "../../core";
import { unreachableCodeOf } from "@plugins/packages/plugins/unreachable/core";
import { agentBrowserBundlesDir, agentBrowserDir } from "../../data-dirs";
import { hostCodeId } from "../../shared/code-id";
import {
  HOST_FILES,
  HOST_ORIGIN,
  HOST_PROTOCOL,
  HostRunPeekSchema,
  HostRunStartedSchema,
  HostCaptureRunWaitSchema,
  HostCallRunWaitSchema,
  HostCloseResultSchema,
  HostErrorBodySchema,
  HostToolResultSchema,
  type HostCallBody,
  type HostCallRunStartBody,
  type HostCallRunWait,
  type HostRunPeek,
  type HostRunRef,
  type HostCaptureRunStartBody,
  type HostCaptureRunWait,
  type HostToolResult,
} from "../../shared/protocol";
import { revertSessionWritesOn } from "../../shared/revert";
import { isProcessAlive } from "@plugins/packages/plugins/process-alive/core";
import { HOST_POOLS } from "@plugins/infra/plugins/host/plugins/host-admission/core";

/**
 * The backend's half of the agent browser: find the machine's host, launch it
 * when there is none, replace it when it runs other code, and forward tool
 * calls to it over its socket. Nothing here holds browser state — that lives
 * in the host process (`bin/host.ts`), which is why it survives this backend's
 * restarts.
 */

const PLUGIN_DIR = joinAppPath(
  PLUGINS_DIR,
  "infra/plugins/mcp/plugins/browser",
);
/** The host's entry, repo-relative: what each launch bundles. */
const HOST_ENTRY = "plugins/infra/plugins/mcp/plugins/browser/bin/host.ts";
/** A launched host must say `ready` within this, or the launch failed. */
const LAUNCH_MS = 30_000;
/** Closing every session (each a context close + a revert) before an upgrade. */
const SHUTDOWN_MS = 60_000;
/** One tool call: a 30 s navigation, a batch of several actions, a screenshot. */
const CALL_MS = 5 * 60_000;

/** Not installed yet is an answer, not a wait: ask for it and say so. */
export class BrowserUnavailableError extends Error {}

export const agentBrowserHostDaemon = defineDaemon({
  name: "mcp-browser.host",
  description:
    "The agent-browser host: one detached process per machine owning the headless Chromium every agent conversation drives (its contexts, tabs, console and network records), so agents' tabs survive backend restarts. Launched on the first browser_* call; exits 5 min after its last session.",
  startedBy: "on-demand",
  // The process is machine-wide; the record is per backend — whichever one
  // launches or finds it on an agent's call.
  where: "every-worktree",
  restart: { kind: "never" },
});

export const agentBrowserStatusWatcher = defineFileWatcher({
  name: "mcp-browser.host-status",
  description:
    "Watches the agent-browser host's status file and pushes the agent-browser status value (sessions, tabs, deadlines) when the host rewrites it.",
  // The one known file, followed on kqueue: heard in milliseconds, where an
  // FSEvents watch of its folder was 3–14 s late while fseventsd was loaded.
  writesWhileOpen: true,
});

let codeIdMemo: Promise<string> | null = null;
/**
 * Which host code this checkout would run: hashed once per process, on the
 * first host lookup (the checkout's source does not change under a running
 * backend — a rebuild restarts it).
 */
function ownCodeId(): Promise<string> {
  // A failed hash (a file vanishing mid-read) is not kept: the next lookup
  // hashes again rather than failing until the backend restarts.
  return (codeIdMemo ??= hostCodeId(PLUGIN_DIR).catch((err: unknown) => {
    codeIdMemo = null;
    throw err;
  }));
}

/** The machine's agent browser, read from the host's own status file. */
export async function readAgentBrowserStatus(): Promise<AgentBrowserStatus> {
  let raw: string;
  try {
    raw = await readFile(agentBrowserDir.file(HOST_FILES.status), "utf-8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return { kind: "absent" };
    }
    throw err;
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    return { kind: "unreadable", reason: `not JSON: ${err.message}` };
  }
  const parsed = AgentBrowserHostStatusSchema.safeParse(json);
  if (!parsed.success) {
    return { kind: "unreadable", reason: parsed.error.message };
  }
  const host = parsed.data;
  if (host.state === "exited") return { kind: "exited", host };
  return isProcessAlive(host.pid)
    ? { kind: "running", host }
    : { kind: "died", host };
}

export const agentBrowserStatusServed = serveValue(agentBrowserStatus, {
  source: "external",
  changes: "notified",
  loader: () => readAgentBrowserStatus(),
});

// ── Waiting on the status file ────────────────────────────────────────────

type Waiter = {
  until: (s: AgentBrowserStatus) => boolean;
  resolve: (s: AgentBrowserStatus) => void;
};
const waiters = new Set<Waiter>();
let watcher: FileWatcher | null = null;
let instance: DaemonInstance | null = null;

async function onStatusChange(): Promise<void> {
  agentBrowserStatusServed.notify();
  const status = await readAgentBrowserStatus();
  // A clean exit closes this backend's record of it as a run that ended well;
  // a host is meant to leave when idle.
  if (status.kind === "exited" && instance !== null) {
    const ended = instance;
    instance = null;
    void runTracked("mcp-browser:drop-exited-host", () => ended.stop());
  }
  for (const w of waiters) {
    if (w.until(status)) {
      waiters.delete(w);
      w.resolve(status);
    }
  }
}

/**
 * Start pushing the status file's changes (every backend serves the value),
 * and list a host already running — one that outlived this backend's previous
 * incarnation — under Background activity.
 */
export async function startStatusWatcher(): Promise<void> {
  if (watcher) return;
  // Following a file in a missing directory fails; it is host-global and tiny.
  await agentBrowserDir.ensure();
  watcher = await agentBrowserStatusWatcher.start({
    files: [agentBrowserDir.file(HOST_FILES.status)],
    onChange: () => runTracked("mcp-browser:status-change", onStatusChange),
  });
  if ((await readAgentBrowserStatus()).kind === "running") followHost();
}

export async function stopStatusWatcher(): Promise<void> {
  const w = watcher;
  watcher = null;
  await w?.stop();
}

/** Resolve on the first status (now, or a later rewrite) `until` accepts. */
async function waitForStatus(
  until: (s: AgentBrowserStatus) => boolean,
  timeoutMs: number,
  what: string,
): Promise<AgentBrowserStatus> {
  await startStatusWatcher();
  const now = await readAgentBrowserStatus();
  if (until(now)) return now;
  let cancelTimer: (() => void) | undefined;
  let waiter: Waiter | undefined;
  try {
    return await new Promise<AgentBrowserStatus>((resolve, reject) => {
      waiter = { until, resolve };
      waiters.add(waiter);
      // Awake time: a wait the machine naps through is not a timeout.
      cancelTimer = armAwakeDeadline(timeoutMs, () => {
        readAgentBrowserStatus().then(
          (last) =>
            reject(
              new Error(
                `[agent-browser] ${what} did not happen within ${timeoutMs}ms (status: ${describe(last)})`,
              ),
            ),
          reject,
        );
      });
    });
  } finally {
    cancelTimer?.();
    if (waiter) waiters.delete(waiter);
  }
}

function describe(s: AgentBrowserStatus): string {
  switch (s.kind) {
    case "absent":
      return "no status file";
    case "unreadable":
      return `unreadable: ${s.reason}`;
    case "running":
      return `running, pid ${s.host.pid}`;
    case "exited":
      return `exited (${s.host.exitReason ?? "no reason"})`;
    case "died":
      return `pid ${s.host.pid} died`;
  }
}

// ── Finding, launching, replacing the host ────────────────────────────────

let ensuring: Promise<void> | null = null;

/** A running host this backend may talk to — launched or replaced if need be. */
export function ensureHost(): Promise<void> {
  ensuring ??= ensureOnce().finally(() => {
    ensuring = null;
  });
  return ensuring;
}

async function ensureOnce(): Promise<void> {
  const status = await readAgentBrowserStatus();
  if (status.kind === "running") {
    const { host } = status;
    if (
      host.protocol === HOST_PROTOCOL &&
      host.codeId === (await ownCodeId())
    ) {
      followHost();
      return;
    }
    // Other code. Main replaces it — main is where merged code lands, so a
    // host that differs from main's is the stale one. Any other backend uses
    // a host that speaks its protocol rather than fight main over it.
    if (!isMain() && host.protocol === HOST_PROTOCOL) {
      followHost();
      return;
    }
    if (!isMain()) {
      throw new Error(
        `The agent browser on this machine speaks protocol ${host.protocol}; this checkout speaks ${HOST_PROTOCOL}. ` +
          "Only main replaces it — rebase onto main, or close its sessions first.",
      );
    }
    await post("/shutdown", { reason: "upgrade" }, SHUTDOWN_MS);
    await waitForStatus(
      (s) => s.kind !== "running" || s.host.pid !== host.pid,
      SHUTDOWN_MS,
      "the old host's exit",
    );
  }
  if (status.kind === "unreadable") await replaceUnreadableHost(status.reason);
  if (status.kind === "died") await reclaimDeadSessions(status.host.sessions);
  await launchHost();
}

/**
 * A status no backend can read: a host is likely running (it holds the lock,
 * so a new one would only lose it and the call would time out on a launch
 * that never happens). Main asks it to leave — it closes its sessions, so its
 * exit status reads again — and launches a fresh one; any other backend says
 * why at once.
 */
async function replaceUnreadableHost(reason: string): Promise<void> {
  if (!(await hostPidAlive())) return;
  const what = `The agent-browser host's status file is unreadable (${reason})`;
  if (!isMain()) {
    throw new Error(
      `${what}. Main replaces such a host on its next browser call; retry in a minute. If it persists, main reads the status fine and this checkout's status schema differs from main's: rebase.`,
    );
  }
  try {
    await post("/shutdown", { reason: "unreadable status" }, SHUTDOWN_MS, what);
  } catch (err) {
    // Nobody serves the socket: the pid file's pid outlived its host (a crash)
    // and was reused, or the host is already leaving. Launch the next one.
    if (unreachableCodeOf(err) === null) throw err;
    return;
  }
  await waitForStatus(
    (s) => s.kind !== "running" && s.kind !== "unreadable",
    SHUTDOWN_MS,
    "the unreadable host's exit",
  );
}

/** Whether the pid the host's pid file names is a live process. */
async function hostPidAlive(): Promise<boolean> {
  let raw: string;
  try {
    raw = await readFile(agentBrowserDir.file(HOST_FILES.pid), "utf-8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw err;
  }
  const pid = Number(raw.trim());
  if (!Number.isInteger(pid) || pid <= 0) {
    throw new Error(
      `The agent-browser host's pid file holds "${raw.trim()}", not a pid.`,
    );
  }
  return isProcessAlive(pid);
}

/** Record a host this backend did not start (or started before a restart). */
function followHost(): void {
  if (instance !== null) return;
  instance = agentBrowserHostDaemon.attach({
    instance: "host",
    pidFile: agentBrowserDir.file(HOST_FILES.pid),
  });
}

/**
 * The sessions a host that died still listed: nothing will close them, so
 * revert each one's writes before a new host takes the status file over.
 */
async function reclaimDeadSessions(
  sessions: readonly AgentBrowserSession[],
): Promise<void> {
  for (const s of sessions)
    await revertSessionWritesOn(s.origins, s.conversationId);
}

async function launchHost(): Promise<void> {
  if (isRelease()) {
    throw new BrowserUnavailableError(
      "The agent browser bundles its host from source, and a compiled release has none to bundle.",
    );
  }
  // The backend never installs (a ~280 MB download on its event loop): it
  // reads, and asks for the install when the browser is not there yet.
  const installed = await readyNow(chromium);
  if (installed.kind === "failed") {
    throw new BrowserUnavailableError(
      `Chromium could not be installed: ${installed.message}. ` +
        "Retry with `./equin deps install chromium`.",
    );
  }
  if (installed.kind !== "ready") {
    await requestDep(chromium);
    throw new BrowserUnavailableError(
      "Chromium is not installed yet — its install (~280 MB, once per machine) " +
        "was requested. Retry in a minute, or run `./equin deps install chromium`.",
    );
  }
  if (instance !== null) {
    const previous = instance;
    instance = null;
    await previous.stop();
  }
  const codeId = await ownCodeId();
  // Never run from this checkout: main's is a per-commit slot a later build
  // may rewrite or delete under a host that outlives this backend.
  const bundle = await bundleDaemon({
    entry: HOST_ENTRY,
    external: PLAYWRIGHT_BUNDLE_EXTERNAL,
    seal: [installed.ready],
    dir: agentBrowserBundlesDir.path,
  });
  try {
    instance = agentBrowserHostDaemon.launchDetached({
      instance: "host",
      argv: [process.execPath, bundle.entry, "--code-id", codeId],
      env: process.env,
      cwd: bundle.dir,
      pidFile: agentBrowserDir.file(HOST_FILES.pid),
      // The host holds its bundle for life: no launch reclaims it under it.
      holdFds: [bundle.inUse],
    });
  } finally {
    bundle.inUse.close();
  }
  await waitForStatus(
    // Our host, or one a concurrent launcher (another backend) won the lock with.
    (s) =>
      s.kind === "running" &&
      s.host.protocol === HOST_PROTOCOL &&
      (s.host.codeId === codeId || !isMain()),
    LAUNCH_MS,
    "the agent-browser host's launch",
  );
}

// ── Talking to it ─────────────────────────────────────────────────────────

/**
 * One request to the host, bounded by `timeoutMs` of awake time. A host that
 * has not answered by then fails naming the request, the bound and what the
 * host was doing — never the abort's bare "The operation timed out.", which
 * reads like the agent's own client giving up.
 */
async function post(
  path: string,
  body: unknown,
  timeoutMs: number,
  what: string = `POST ${path}`,
  until?: AbortSignal,
): Promise<Response> {
  const bound = awakeTimeoutSignal(timeoutMs);
  try {
    return await fetch(`${HOST_ORIGIN}${path}`, {
      unix: agentBrowserDir.file(HOST_FILES.socket),
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: until === undefined ? bound : AbortSignal.any([bound, until]),
      // Bun's own idle limit off: a long-poll sends nothing until it answers,
      // and `bound` (awake time) is the one bound.
      timeout: false,
    });
  } catch (err) {
    if (until?.aborted) throw err;
    if (!(err instanceof Error) || err.name !== "TimeoutError") throw err;
    const status = await readAgentBrowserStatus();
    throw new Error(
      `[agent-browser] the host did not answer ${what} within ${timeoutMs / 1000} s of awake time (host: ${describe(status)}${describeDrives(status)}). ` +
        "Its Chromium may be wedged, or the call queued that long for a slot: see the health report's Agent browser row.",
      { cause: err },
    );
  }
}

/** The drive slots a running host's calls hold and wait for. */
function describeDrives(s: AgentBrowserStatus): string {
  if (s.kind !== "running") return "";
  const { running, waiting } = s.host.drives;
  return `; its calls: ${running} driving a page, ${waiting} waiting for a slot of the host-wide e2e pool (${HOST_POOLS.e2e.size} slots: ${HOST_POOLS.e2e.size - HOST_POOLS.e2e.backgroundLimit} kept for agent-browser calls, the rest shared with every \`./equin run …/e2e/…\` script — see their ops in the op-status banner)`;
}

/** Run one tool on the host. A tool's own failure throws its message. */
export async function callHostTool(
  call: HostCallBody,
): Promise<HostToolResult> {
  await ensureHost();
  let res: Response;
  try {
    res = await post("/call", call, CALL_MS, `${call.tool}`);
  } catch (err) {
    // The host left between the status read and the call (idle exit, an
    // upgrade by main): find or launch the next one, once.
    if (unreachableCodeOf(err) === null) throw err;
    await ensureHost();
    res = await post("/call", call, CALL_MS, `${call.tool}`);
  }
  const body: unknown = await res.json();
  if (res.ok) return HostToolResultSchema.parse(body);
  const error = HostErrorBodySchema.safeParse(body);
  throw new Error(
    error.success
      ? error.data.error
      : `[agent-browser] host answered HTTP ${res.status}: ${JSON.stringify(body)}`,
  );
}

/**
 * A running host that predates `POST /capture-runs/*` (added routes: no
 * protocol bump). Only main replaces the host, so a checkout whose host code
 * is newer than main's cannot capture until main runs it.
 */
export class HostCannotCaptureError extends Error {}

/** How long a wait on a capture run may stay open, past the run tool's own 9-minute bound. */
const CAPTURE_WAIT_MS = 10 * 60_000;

/**
 * One host-run request: the host found (or launched) first, a host that left
 * in between found again once, 404 read as a host predating the run's routes
 * (`missing` makes the error), and the body parsed. `signal` stops the
 * request (a wait the caller gave up).
 *
 * `noHost`: a request about a run that already exists (a peek, a wait) —
 * answered by it when no host runs, never by launching one: a host that is
 * gone took its runs with it, and a fresh one would know none.
 */
async function postRun<T>(
  path: string,
  body: unknown,
  parse: (json: unknown) => T,
  opts: {
    timeoutMs: number;
    signal?: AbortSignal;
    what: string;
    missing: () => Error;
    noHost?: () => T;
  },
): Promise<T> {
  const send = () => post(path, body, opts.timeoutMs, opts.what, opts.signal);
  let res: Response;
  if (opts.noHost !== undefined) {
    if ((await readAgentBrowserStatus()).kind !== "running")
      return opts.noHost();
    try {
      res = await send();
    } catch (err) {
      if (unreachableCodeOf(err) === null) throw err;
      return opts.noHost();
    }
  } else {
    await ensureHost();
    try {
      res = await send();
    } catch (err) {
      if (unreachableCodeOf(err) === null) throw err;
      await ensureHost();
      res = await send();
    }
  }
  if (res.status === 404) throw opts.missing();
  const json: unknown = await res.json();
  if (res.ok) return parse(json);
  const error = HostErrorBodySchema.safeParse(json);
  throw new Error(
    error.success
      ? error.data.error
      : `[agent-browser] host answered HTTP ${res.status}: ${JSON.stringify(json)}`,
  );
}

/** One capture-run request ({@link postRun}): 404 is {@link HostCannotCaptureError}. */
function postCaptureRun<T>(
  path: string,
  body: unknown,
  parse: (json: unknown) => T,
  opts: { timeoutMs: number; signal?: AbortSignal; noHost?: () => T },
): Promise<T> {
  return postRun(path, body, parse, {
    ...opts,
    what: "the before / after capture",
    missing: () =>
      new HostCannotCaptureError(
        `The agent browser host running on this machine predates before / after capture runs (it has no ${path} route). ` +
          "Only main replaces the host, so captures work once main runs this code — until then, capture the two PNGs yourself " +
          "(screenshot.ts against main and against this build) and pass them as beforePath / afterPath.",
      ),
  });
}

/** Start a before / after capture as a host run; answers its id at once. */
export async function startHostCaptureRun(
  body: HostCaptureRunStartBody,
): Promise<string> {
  const started = await postCaptureRun(
    "/capture-runs/start",
    body,
    (json) => HostRunStartedSchema.parse(json),
    { timeoutMs: SHUTDOWN_MS },
  );
  return started.runId;
}

/** Where a capture run stands (`unknown`: not this conversation's, or the host restarted). */
export function peekHostCaptureRun(ref: HostRunRef): Promise<HostRunPeek> {
  return postCaptureRun(
    "/capture-runs/peek",
    ref,
    (json) => HostRunPeekSchema.parse(json),
    { timeoutMs: SHUTDOWN_MS, noHost: () => ({ kind: "unknown" }) },
  );
}

/**
 * Wait for a capture run to end, or until `until` aborts — then `null`, the
 * run going on in the host.
 */
export async function awaitHostCaptureRun(
  ref: HostRunRef,
  until: AbortSignal,
): Promise<HostCaptureRunWait | null> {
  if (until.aborted) return null;
  try {
    return await postCaptureRun(
      "/capture-runs/wait",
      ref,
      (json) => HostCaptureRunWaitSchema.parse(json),
      {
        timeoutMs: CAPTURE_WAIT_MS,
        signal: until,
        noHost: () => ({ kind: "unknown" }),
      },
    );
  } catch (err) {
    if (until.aborted) return null;
    throw err;
  }
}

/**
 * A running host that predates `POST /call-runs/*` (added routes: no protocol
 * bump). The caller runs the call through `/call` instead, inside its
 * request, until main replaces the host.
 */
export class HostPredatesCallRunsError extends Error {}

/** How long a wait on a call run may stay open, past the run tool's own 9-minute bound. */
const CALL_RUN_WAIT_MS = 10 * 60_000;

function postCallRun<T>(
  path: string,
  body: unknown,
  parse: (json: unknown) => T,
  opts: {
    timeoutMs: number;
    signal?: AbortSignal;
    what: string;
    noHost?: () => T;
  },
): Promise<T> {
  return postRun(path, body, parse, {
    ...opts,
    missing: () =>
      new HostPredatesCallRunsError(
        `The agent browser host predates call runs (no ${path} route).`,
      ),
  });
}

/**
 * Start browser tool calls as a host run; answers its id at once. Throws
 * {@link HostPredatesCallRunsError} on a host without the routes.
 */
export async function startHostCallRun(
  body: HostCallRunStartBody,
): Promise<string> {
  const started = await postCallRun(
    "/call-runs/start",
    body,
    (json) => HostRunStartedSchema.parse(json),
    { timeoutMs: SHUTDOWN_MS, what: body.calls.map((c) => c.tool).join(", ") },
  );
  return started.runId;
}

/** Where a call run stands (`unknown`: not this conversation's, or the host restarted). */
export function peekHostCallRun(ref: HostRunRef): Promise<HostRunPeek> {
  return postCallRun(
    "/call-runs/peek",
    ref,
    (json) => HostRunPeekSchema.parse(json),
    {
      timeoutMs: SHUTDOWN_MS,
      what: `the browser call ${ref.runId}`,
      noHost: () => ({ kind: "unknown" }),
    },
  );
}

/**
 * Wait for a call run to end, or until `until` aborts — then `null`, the run
 * going on in the host.
 */
export async function awaitHostCallRun(
  ref: HostRunRef,
  until: AbortSignal,
): Promise<HostCallRunWait | null> {
  if (until.aborted) return null;
  try {
    return await postCallRun(
      "/call-runs/wait",
      ref,
      (json) => HostCallRunWaitSchema.parse(json),
      {
        timeoutMs: CALL_RUN_WAIT_MS,
        signal: until,
        what: `the browser call ${ref.runId}`,
        noHost: () => ({ kind: "unknown" }),
      },
    );
  } catch (err) {
    if (until.aborted) return null;
    throw err;
  }
}

/**
 * Close a conversation's session when one is open — never launching a host to
 * find out. A host that died still listing it gets its writes reverted here.
 */
export async function closeConversationSession(
  conversationId: string,
): Promise<boolean> {
  const status = await readAgentBrowserStatus();
  if (status.kind === "died") {
    const held = status.host.sessions.find(
      (s) => s.conversationId === conversationId,
    );
    if (held) await revertSessionWritesOn(held.origins, conversationId);
    return false;
  }
  if (status.kind !== "running") return false;
  if (!status.host.sessions.some((s) => s.conversationId === conversationId)) {
    return false;
  }
  const res = await post("/close", { conversationId }, SHUTDOWN_MS);
  if (!res.ok) {
    throw new Error(
      `[agent-browser] closing ${conversationId}'s session failed: HTTP ${res.status} ${await res.text()}`,
    );
  }
  return HostCloseResultSchema.parse(await res.json()).closed;
}
