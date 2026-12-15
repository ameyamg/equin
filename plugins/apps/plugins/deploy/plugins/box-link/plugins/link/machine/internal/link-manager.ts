import {
  runInRootContext,
  runTracked,
} from "@plugins/infra/plugins/runtime-profiler/core";
import { createCoalescer } from "@plugins/packages/plugins/coalesce/core";
import { createKeyedMutex } from "@plugins/packages/plugins/keyed-mutex/core";
import { isMain } from "@plugins/infra/plugins/runtime-identity/core";
import { boxLinkStreamResponse } from "@plugins/apps/plugins/deploy/plugins/box-link/plugins/box/machine";
import {
  onSleepReadingChanged,
  sleptDuring,
} from "@plugins/infra/plugins/host/plugins/machine-sleep/server";
import {
  armAwakeDeadline,
  wallNow,
} from "@plugins/packages/plugins/deadline/core";
import {
  latestDeployRun,
  onDeployRunChanged,
} from "@plugins/apps/plugins/deploy/plugins/deployments/server";
import {
  BOX_LINK_STREAM_PATH,
  type BoxLink,
  type LinkRefusal,
} from "@plugins/apps/plugins/deploy/plugins/box-link/core";
import type { SshTunnelFailureKind } from "@plugins/infra/plugins/ssh/core";
import { UnreachableError } from "@plugins/packages/plugins/unreachable/core";
import { noteUnreachable } from "@plugins/infra/plugins/health/plugins/internet/server";
import {
  initialLink,
  linkRecordChanged,
  linkStateChanged,
  reduceLink,
  type LinkEnv,
  type LinkEvent,
} from "../../shared/reducer";
import {
  onLinkTargetsChanged,
  readKeptBoxLinks,
  readKeptPublicPaths,
  writeBoxLinkState,
  type KeptBoxLink,
} from "@plugins/apps/plugins/deploy/plugins/box-link/plugins/link/server";
import {
  readLinkTargets,
  type LinkDeployment,
  type LinkTarget,
} from "./targets";
import { openTunnel, type Tunnel } from "./tunnel";
import {
  createStreamClient,
  type StreamClient,
  type StreamFailure,
  type StreamTransport,
} from "./stream-client";
import { createTunnelEvidence, type TunnelEvidence } from "./tunnel-evidence";
import { dispatchBoxHello, dispatchBoxSignal } from "../../shared/signals";
import {
  dropLink,
  linkOf,
  linkedDeploymentIds,
  setLink,
  setPublicPath,
  setRealBox,
} from "./store";
import { boxLinksServed, siteHealthServed } from "./served";

// The driver of every link this instance holds: it opens what the targets
// say (one tunnel per real server, one stream client per deployment), turns
// what the tunnels and streams report into the reducer's events, keeps the
// records (store), pushes the two live values and persists a state change.
// Every reaction is push-based: the targets' NOTIFY, the tunnel's daemon
// transitions and socket watch, the stream's frames, a wake, a deploy run.

/** One server's links: how its deployments are reached, and their streams. */
interface ServerEntry {
  target: LinkTarget;
  /** The SSH tunnel (`ssh` targets only); `null` once it refused. */
  tunnel: Tunnel | null;
  streams: Map<string, StreamClient>;
  /** What the tunnel's live incarnation showed of itself (`ssh` targets). */
  evidence: TunnelEvidence;
}

const servers = new Map<string, ServerEntry>();
/** Servers a Retry asked to reopen whatever their target says. */
const forceReopen = new Set<string>();
const graceTimers = new Map<string, { until: number; cancel: () => void }>();
const persistLock = createKeyedMutex("box-link.persist");
/** What each link's row holds: seeded from the kept rows, kept by every write. */
const writtenRecords = new Map<string, KeptBoxLink>();
/** Writes started and not settled yet, so the boot hook can wait for its own. */
const persisting = new Set<Promise<void>>();
let kept = new Map<string, KeptBoxLink>();
let stops: (() => void)[] = [];
let started = false;

// ── records ────────────────────────────────────────────────────────────────

function envOf(prev: BoxLink, at: number): LinkEnv {
  return {
    sleptMs: sleptDuring(prev.lastHeardAt ?? prev.since, at),
    deployRunning: latestDeployRun(prev.deploymentId)?.status === "running",
  };
}

/** The ONE way a link's record changes. */
function dispatch(deploymentId: string, ev: LinkEvent): void {
  const prev = linkOf(deploymentId);
  if (prev === undefined) return; // dropped meanwhile
  const needsEnv =
    ev.kind === "failure" || ev.kind === "grace-check" || ev.kind === "wake";
  const env: LinkEnv = needsEnv
    ? envOf(prev, ev.at)
    : { sleptMs: null, deployRunning: false };
  const next = reduceLink(prev, ev, env);
  if (next === prev) return;
  setLink(next);
  boxLinksServed.notify();
  if (linkStateChanged(prev.state, next.state)) {
    if (linkRecordChanged(prev.state, next.state)) persist(deploymentId);
    siteHealthServed.notify();
  }
  armGrace(next);
}

function armGrace(link: BoxLink): void {
  const id = link.deploymentId;
  const current = graceTimers.get(id);
  if (link.state.kind !== "reconnecting") {
    current?.cancel();
    graceTimers.delete(id);
    return;
  }
  const until = link.state.graceUntil;
  if (current?.until === until) return;
  current?.cancel();
  graceTimers.set(id, {
    until,
    cancel: armAwakeDeadline(Math.max(0, until - wallNow("schedule")), () => {
      graceTimers.delete(id);
      dispatch(id, { kind: "grace-check", at: Date.now() });
    }),
  });
}

/** The row would say the same: everything but `since` (when it got there). */
function sameRecord(written: KeptBoxLink, link: BoxLink): boolean {
  const rest = (r: KeptBoxLink) =>
    JSON.stringify([r.lastHeardAt, r.lastBeat, r.lastError, r.hello]);
  return (
    !linkStateChanged(written.state, link.state) && rest(written) === rest(link)
  );
}

/**
 * Write the link's CURRENT record (so writes landing out of order cannot
 * regress it) — unless its row already holds that state. A link starts over
 * as `connecting` on every boot and the row is not written for it, so a link
 * that lands on its row's record again (a server still refused: the same
 * refusal on every restart of main) has nothing to write.
 */
function persist(deploymentId: string): void {
  const write = runTracked("box-link: persist a link's state", () =>
    persistLock.run(deploymentId, async () => {
      const link = linkOf(deploymentId);
      if (link === undefined) return;
      const written = writtenRecords.get(deploymentId);
      if (written !== undefined && sameRecord(written, link)) return;
      await writeBoxLinkState(link);
      writtenRecords.set(deploymentId, link);
    }),
  );
  // One promise carries the write's outcome: `finally` passes a rejection on,
  // so a failed write still surfaces — as the boot hook's failure when it
  // waits for it, as an unhandled rejection otherwise — and only once.
  const tracked: Promise<void> = write.finally(() =>
    persisting.delete(tracked),
  );
  persisting.add(tracked);
}

// ── servers ────────────────────────────────────────────────────────────────

function sameTarget(a: LinkTarget, b: LinkTarget): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "ssh" && b.kind === "ssh") return a.signature === b.signature;
  if (a.kind === "blocked" && b.kind === "blocked" && a.reason !== b.reason)
    return false;
  return JSON.stringify(a.deployments) === JSON.stringify(b.deployments);
}

/**
 * In this process: a demo's stand-in box IS this instance, so its stream is
 * produced right here, never dialed. Through the gateway it was a connection
 * from this backend to its own namespace, held open by the beats forever, so
 * the gateway's idle sweep never stopped the backend (five promo-film
 * backends held up for days, 2026-11-27). With no connection to hold, a
 * backend cannot keep itself awake through its own link.
 */
const inThisProcess: StreamTransport = (path, signal) => {
  if (path !== BOX_LINK_STREAM_PATH) {
    throw new Error(
      `box-link: a stand-in serves only ${BOX_LINK_STREAM_PATH}, not ${path}`,
    );
  }
  // Its own context, as a served request's would be: the producer outlives
  // the client's "stream connect" span it would otherwise start inside.
  return Promise.resolve(
    runInRootContext(() =>
      boxLinkStreamResponse(new Request(`http://stand-in${path}`, { signal })),
    ),
  );
};

/** Through the tunnel's socket to the box gateway's loopback port. */
function throughSocket(socket: string, d: LinkDeployment): StreamTransport {
  return (path, signal) =>
    fetch(`http://127.0.0.1:${String(d.loopbackPort)}${path}`, {
      unix: socket,
      signal,
    });
}

function downFailure(deploymentId: string, error: string): void {
  dispatch(deploymentId, {
    kind: "failure",
    at: Date.now(),
    failure: "down",
    sshKind: null,
    dial: null,
    error,
  });
}

/**
 * A stream's failure, on evidence: the box answered → `down`. With no answer
 * there is no tunnel to doubt on a stand-in (this process's own producer did
 * not answer: `down`); through a tunnel it is `down` only once ssh shows it
 * answered — until then it concludes nothing, and the tunnel's exit names it.
 */
function onStreamFailed(
  deploymentId: string,
  evidence: TunnelEvidence | null,
  f: StreamFailure,
): void {
  if (f.answered || evidence === null) {
    evidence?.heard(deploymentId);
    downFailure(deploymentId, f.error);
    return;
  }
  if (evidence.unanswered(deploymentId, f.startedAt, f.error) === "down") {
    downFailure(deploymentId, f.error);
    return;
  }
  dispatch(deploymentId, {
    kind: "unanswered",
    at: Date.now(),
    error: f.error,
  });
}

function streamFor(
  deploymentId: string,
  transport: StreamTransport,
  evidence: TunnelEvidence | null,
): StreamClient {
  return createStreamClient(transport, {
    hello(frame) {
      evidence?.heard(deploymentId);
      const hello = {
        buildId: frame.buildId,
        startedAt: frame.startedAt,
        v: frame.v,
      };
      dispatch(deploymentId, { kind: "hello", at: Date.now(), hello });
      if (linkOf(deploymentId)?.state.kind === "live") {
        dispatchBoxHello(deploymentId, hello);
      }
    },
    beat(frame) {
      const { kind: _kind, ...beat } = frame;
      dispatch(deploymentId, { kind: "beat", at: Date.now(), beat });
    },
    signal(source, payload) {
      dispatch(deploymentId, { kind: "heard", at: Date.now() });
      dispatchBoxSignal(deploymentId, source, payload);
    },
    routeMissing(error) {
      dispatch(deploymentId, { kind: "route-missing", at: Date.now(), error });
    },
    failed(failure) {
      onStreamFailed(deploymentId, evidence, failure);
    },
  });
}

function refusalOf(kind: SshTunnelFailureKind): LinkRefusal {
  switch (kind) {
    case "auth":
    case "host-key-mismatch":
    case "forwarding-refused":
      return kind;
    case "dns":
    case "unreachable":
    case "timeout":
    case "disconnected":
    case "unknown":
      throw new Error(
        `box-link: a retryable ssh failure (${kind}) reported as refused`,
      );
  }
}

async function openServer(target: LinkTarget): Promise<void> {
  const at = Date.now();
  for (const d of target.deployments) {
    setRealBox(d.deploymentId, target.kind !== "stand-in");
    const existing = linkOf(d.deploymentId);
    if (existing === undefined) {
      setLink(
        initialLink(d.deploymentId, at, kept.get(d.deploymentId) ?? null),
      );
    } else {
      dispatch(d.deploymentId, { kind: "restart", at });
    }
  }
  const entry: ServerEntry = {
    target,
    tunnel: null,
    streams: new Map(),
    evidence: createTunnelEvidence(),
  };
  servers.set(target.serverId, entry);
  switch (target.kind) {
    case "stand-in":
      for (const d of target.deployments) {
        const stream = streamFor(d.deploymentId, inThisProcess, null);
        entry.streams.set(d.deploymentId, stream);
        stream.enable();
      }
      return;
    case "blocked":
      for (const d of target.deployments) {
        dispatch(d.deploymentId, {
          kind: "refused",
          at,
          reason: target.reason,
          error: null,
        });
      }
      return;
    case "ssh": {
      const ids = target.deployments.map((d) => d.deploymentId);
      const tunnel = await openTunnel(
        target.serverId,
        target.target,
        target.deployments,
        {
          ready() {
            entry.evidence.reset();
            for (const s of entry.streams.values()) {
              s.enable();
              s.kick();
            }
          },
          answered() {
            for (const { deploymentId, error } of entry.evidence.sshAnswered(
              Date.now(),
            )) {
              downFailure(deploymentId, error);
            }
          },
          lost(kind, message, unreachable) {
            entry.evidence.reset();
            for (const s of entry.streams.values()) s.disable();
            const at = Date.now();
            // A dial that never reached the box asks the internet monitor
            // whether the machine is offline; the row reads it as caused by
            // the internet only while an outage the probe confirmed holds it.
            const dial =
              unreachable === null
                ? null
                : noteUnreachable(
                    new UnreachableError({
                      host: target.target.host,
                      code: unreachable,
                      at,
                      cause: new Error(message),
                    }),
                  );
            for (const id of ids) {
              dispatch(id, {
                kind: "failure",
                at,
                failure: "unreachable",
                sshKind: kind,
                dial,
                error: message,
              });
            }
          },
          refused(kind, message) {
            entry.tunnel = null;
            for (const s of entry.streams.values()) s.disable();
            for (const id of ids) {
              dispatch(id, {
                kind: "refused",
                at: Date.now(),
                reason: refusalOf(kind),
                error: message,
              });
            }
          },
        },
      );
      entry.tunnel = tunnel;
      for (const d of target.deployments) {
        const socket = tunnel.sockets.get(d.deploymentId)!;
        entry.streams.set(
          d.deploymentId,
          streamFor(d.deploymentId, throughSocket(socket, d), entry.evidence),
        );
      }
      return;
    }
  }
}

async function closeServer(serverId: string): Promise<void> {
  const entry = servers.get(serverId);
  if (entry === undefined) return;
  servers.delete(serverId);
  for (const s of entry.streams.values()) s.disable();
  await entry.tunnel?.close();
}

/** Bring what is open in line with what the targets say. */
const reconcile = createCoalescer({
  name: "box-link.reconcile",
  async run() {
    if (!started) return;
    const targets = await readLinkTargets({ realBoxes: isMain() });
    const wanted = new Map(targets.map((t) => [t.serverId, t]));
    for (const [serverId, entry] of [...servers]) {
      const t = wanted.get(serverId);
      if (
        t === undefined ||
        !sameTarget(entry.target, t) ||
        forceReopen.has(serverId)
      ) {
        await closeServer(serverId);
      }
    }
    forceReopen.clear();
    const linked = new Set(
      targets.flatMap((t) => t.deployments.map((d) => d.deploymentId)),
    );
    let dropped = false;
    for (const id of linkedDeploymentIds()) {
      if (linked.has(id)) continue;
      graceTimers.get(id)?.cancel();
      graceTimers.delete(id);
      dropped = dropLink(id) || dropped;
    }
    for (const t of targets) {
      if (!servers.has(t.serverId)) await openServer(t);
    }
    boxLinksServed.notify();
    if (dropped) siteHealthServed.notify();
  },
});

// ── reactions ──────────────────────────────────────────────────────────────

/** This computer woke: every link gets a fresh grace and reconnects now. */
function onWake(): void {
  const at = Date.now();
  for (const id of linkedDeploymentIds()) dispatch(id, { kind: "wake", at });
  for (const entry of servers.values()) {
    entry.tunnel?.respawnNow();
    for (const s of entry.streams.values()) s.kick();
  }
}

function streamOf(
  deploymentId: string,
): { entry: ServerEntry; stream: StreamClient | undefined } | null {
  for (const entry of servers.values()) {
    if (entry.target.deployments.some((d) => d.deploymentId === deploymentId)) {
      return { entry, stream: entry.streams.get(deploymentId) };
    }
  }
  return null;
}

/**
 * A successful deploy run: an `outdated` box may serve the stream now, and a
 * `refused` one may let the link in now — converge mints the link key and
 * installs the `equin-link` account with every site's port on the server,
 * which is the fix for `no-link-key`, `auth` and `forwarding-refused`. The
 * key is a secret, not a row, so no targets NOTIFY says it appeared: the
 * server is reopened from its current target here.
 */
function onRun(run: { deploymentId: string; status: string }): void {
  if (run.status !== "succeeded") return;
  const kind = linkOf(run.deploymentId)?.state.kind;
  if (kind === "refused") {
    dispatch(run.deploymentId, { kind: "restart", at: Date.now() });
    const found = streamOf(run.deploymentId);
    if (found !== null) forceReopen.add(found.entry.target.serverId);
    reconcile.trigger();
    return;
  }
  // An outdated link starts over: the deploy may have shipped the stream.
  if (kind === "outdated") {
    dispatch(run.deploymentId, { kind: "restart", at: Date.now() });
  } else if (kind !== "down") {
    return;
  }
  // A run that passed its health gate (a deploy, a Restart site) means equin
  // answers again: reconnect now rather than at the end of the backoff.
  streamOf(run.deploymentId)?.stream?.kick();
}

/** What a Retry did, for its endpoint. */
export type RetryOutcome = "retried" | "not-linked";

/**
 * Retry now: a refused or blocked server is reopened from its current
 * target (a fixed key, a new pin); otherwise the tunnel respawns without its
 * backoff and the stream reconnects. A sticky state (`refused`, `outdated`)
 * starts over as `connecting`; a live or retrying link is not reset.
 */
export async function retryLink(deploymentId: string): Promise<RetryOutcome> {
  const found = streamOf(deploymentId);
  const link = linkOf(deploymentId);
  if (found === null || link === undefined) return "not-linked";
  const kind = link.state.kind;
  if (kind === "refused" || kind === "outdated") {
    dispatch(deploymentId, { kind: "restart", at: Date.now() });
  }
  const { entry, stream } = found;
  if (
    entry.target.kind === "blocked" ||
    (entry.target.kind === "ssh" && entry.tunnel === null)
  ) {
    forceReopen.add(entry.target.serverId);
    await reconcile.run();
    return "retried";
  }
  entry.tunnel?.respawnNow();
  stream?.kick();
  return "retried";
}

// ── lifecycle ──────────────────────────────────────────────────────────────

/** Open every link this instance holds, and follow what changes them. */
export async function startBoxLinks(): Promise<void> {
  kept = await readKeptBoxLinks();
  for (const [id, k] of kept) writtenRecords.set(id, k);
  // The public-path probe's records, so a restart mid-outage keeps its miss
  // count (the probe itself is the scheduled public-probe job).
  for (const [id, path] of await readKeptPublicPaths()) setPublicPath(id, path);
  started = true;
  stops = [
    await onLinkTargetsChanged(() => reconcile.trigger()),
    onSleepReadingChanged(onWake),
    onDeployRunChanged(onRun),
  ];
  await reconcile.run();
  // What the first reconcile changed is this hook's work: a refusal it
  // settled is written before the hook returns, not left running into the
  // restart replay (report-1796738559-gsvq40).
  // Looped: a write started during the wait (a tunnel refusing) is the
  // hook's too.
  while (persisting.size > 0) await Promise.all(persisting);
}

/** Close every tunnel and stream (the backend is stopping). */
export async function stopBoxLinks(): Promise<void> {
  started = false;
  for (const stop of stops) stop();
  stops = [];
  for (const { cancel } of graceTimers.values()) cancel();
  graceTimers.clear();
  for (const serverId of [...servers.keys()]) await closeServer(serverId);
}
