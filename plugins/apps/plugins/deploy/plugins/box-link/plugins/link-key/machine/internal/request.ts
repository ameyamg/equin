import { join } from "node:path";
import { lstat, readFile } from "@plugins/packages/plugins/timed-fs/core";
import { spawnCaptured } from "@plugins/infra/plugins/spawn/core";
import {
  classifyTunnelStderr,
  isForwardTargetRefusal,
  materializeHermetic,
  sshTunnelArgv,
  tunnelFailureMessage,
  type SshTarget,
} from "@plugins/infra/plugins/ssh/server";
import type { SshTunnelFailureKind } from "@plugins/infra/plugins/ssh/core";
import { TUNNEL_REMOTE_HOST } from "@plugins/infra/plugins/ssh/core";
import { defineFileWatcher } from "@plugins/infra/plugins/file-watcher/server";
import { awakeTimeoutSignal } from "@plugins/packages/plugins/deadline/core";
import type {
  LinkRequest,
  LinkRequestOutcome,
  LinkTransportImpl,
} from "../../server";

/** The dial's budget when the target names none: connect + authenticate. */
const DEFAULT_CONNECT_MS = 15_000;
/** Slack past connect + request before the ssh child is killed outright. */
const KILL_SLACK_MS = 5_000;

/** Hears a one-shot forward's socket appear: ssh binds it only once authenticated. */
export const linkForwardSocketWatcher = defineFileWatcher({
  name: "deploy.link-key.forward-socket",
  description:
    "Notices a one-shot link forward's local socket appear, which is how a host-only request over the link key knows ssh authenticated and may send.",
  extensions: [".sock"],
  debounceMs: 0,
});

/**
 * Why a request whose connection broke got no answer, from what ssh logged:
 * a forward's target refusing is the site not listening; any failure ssh
 * names is ssh's; nothing named is a closed connection, the client's own
 * error kept. Pure, so the table is tested without a box.
 */
export function judgeBrokenRequest(
  sshLog: string,
  clientError: string,
): LinkRequestOutcome {
  if (sshLog.split("\n").some((line) => isForwardTargetRefusal(line))) {
    return { kind: "no-answer", reason: "refused", message: clientError };
  }
  const kind = classifyTunnelStderr(sshLog);
  if (kind !== "unknown") {
    return {
      kind: "ssh-failed",
      failure: kind,
      message: tunnelFailureMessage(kind, sshLog),
      stderr: sshLog,
    };
  }
  return {
    kind: "no-answer",
    reason: "closed",
    message: [clientError, sshLog.trim()].filter((s) => s !== "").join("\n"),
  };
}

/** Why ssh ended before its forward came up, from what it logged. */
export function judgeEarlyExit(
  sshLog: string,
  timedOut: boolean,
): LinkRequestOutcome {
  const failure: SshTunnelFailureKind = timedOut
    ? "timeout"
    : classifyTunnelStderr(sshLog);
  return {
    kind: "ssh-failed",
    failure,
    message: tunnelFailureMessage(failure, sshLog),
    stderr: sshLog,
  };
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw err;
  }
}

async function readLog(path: string): Promise<string> {
  try {
    return await readFile(path, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return "";
    throw err;
  }
}

/** The body, or null once it is past `max` bytes (the rest left unread). */
async function readCapped(
  res: Response,
  max: number | undefined,
): Promise<string | null> {
  if (max === undefined) return await res.text();
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) {
    await res.body?.cancel();
    return null;
  }
  if (res.body === null) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/** How the forward's ssh child ended: on its own (a failure), or stopped by us. */
type ForwardRun =
  | { kind: "ended"; result: Awaited<ReturnType<typeof spawnCaptured>> }
  | { kind: "stopped" };

/** The stop reason handed to the ssh child's signal once the request is done. */
class ForwardDone extends Error {
  override readonly name = "ForwardDone";
}

/**
 * The link transport this computer provides (`LinkTransport`): one HTTP
 * request to `127.0.0.1:<remotePort>` on the box over a one-shot forward with
 * the link key: a hermetic `ssh -N -L <socket>:127.0.0.1:<port>`
 * (its diagnostics to a log file in the session dir, `-E`), the request sent
 * once the socket appears (ssh binds it only after it authenticated), then
 * ssh stopped. The request reaches the install's GATEWAY on its loopback
 * port exactly as a `curl` on the box would: the gateway appends its one
 * proxy hop, so `hostOnly` routes answer it.
 *
 * Never throws for a state of the box or the network — each is an arm of
 * {@link LinkRequestOutcome}. A local fault (the scratch dir, the watcher)
 * throws.
 */
async function requestOverLink(
  target: SshTarget,
  remotePort: number,
  request: LinkRequest,
): Promise<LinkRequestOutcome> {
  const connectMs = target.timeoutMs ?? DEFAULT_CONNECT_MS;
  const handle = await materializeHermetic(target, { budgetMs: connectMs });
  const socket = join(handle.dir, "f.sock");
  const logFile = join(handle.dir, "ssh.log");
  const stop = new AbortController();
  let watcher: Awaited<
    ReturnType<typeof linkForwardSocketWatcher.start>
  > | null = null;
  let run: Promise<ForwardRun> | null = null;
  try {
    let markReady!: () => void;
    const ready = new Promise<"ready">((resolve) => {
      markReady = () => resolve("ready");
    });
    watcher = await linkForwardSocketWatcher.start({
      dirs: [handle.dir],
      label: `${target.host}:${String(remotePort)}`,
      onChange: async () => {
        if (await exists(socket)) markReady();
      },
    });
    const argv = sshTunnelArgv(handle, [{ localSocket: socket, remotePort }], {
      logFile,
    });
    // Ends on its own only when ssh fails; otherwise stopped below.
    run = spawnCaptured(argv, {
      timeoutMs: connectMs + request.answerMs + KILL_SLACK_MS,
      signal: stop.signal,
    }).then(
      (result): ForwardRun => ({ kind: "ended", result }),
      (err: unknown): ForwardRun => {
        if (err instanceof ForwardDone) return { kind: "stopped" };
        throw err;
      },
    );
    const first = await Promise.race([ready, run]);
    if (first !== "ready") {
      if (first.kind === "stopped") {
        throw new Error("requestOverLink: ssh was stopped before it was used");
      }
      return judgeEarlyExit(
        `${await readLog(logFile)}${first.result.stderr}`,
        first.result.timedOut,
      );
    }

    let outcome: LinkRequestOutcome | { kind: "broke"; error: string };
    try {
      const res = await fetch(
        `http://${TUNNEL_REMOTE_HOST}:${String(remotePort)}${request.pathAndQuery}`,
        {
          unix: socket,
          method: request.method ?? "GET",
          signal: awakeTimeoutSignal(request.answerMs),
          ...(request.jsonBody === undefined
            ? {}
            : {
                body: request.jsonBody,
                headers: { "content-type": "application/json" },
              }),
        },
      );
      outcome = {
        kind: "response",
        status: res.status,
        body: await readCapped(res, request.maxAnswerBytes),
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === "TimeoutError") {
        outcome = {
          kind: "no-answer",
          reason: "timeout",
          message: `No answer within ${String(request.answerMs / 1000)} s.`,
        };
      } else if (err instanceof Error) {
        // The forwarded connection broke: ssh's log says why (the port
        // refused, the forward was prohibited, the session dropped).
        outcome = { kind: "broke", error: err.message };
      } else {
        throw err;
      }
    }

    stop.abort(new ForwardDone("the request over the link is done"));
    const ended = await run;
    if (outcome.kind !== "broke") return outcome;
    const log = `${await readLog(logFile)}${
      ended.kind === "ended" ? ended.result.stderr : ""
    }`;
    return judgeBrokenRequest(log, outcome.error);
  } finally {
    // A throw mid-request: ssh is stopped and reaped before its dir goes.
    if (!stop.signal.aborted) stop.abort(new ForwardDone("abandoned"));
    if (run !== null) await run;
    await watcher?.stop();
    await handle.dispose();
  }
}

/** {@link requestOverLink} as the `LinkTransport` host service. */
export const sshLinkTransport: LinkTransportImpl = { request: requestOverLink };
