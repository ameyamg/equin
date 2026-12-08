import { spawnCaptured } from "@plugins/infra/plugins/spawn/core";
import {
  classifyTunnelStderr,
  isForwardTargetRefusal,
  materializeHermetic,
  sshRun,
  type SshTarget,
} from "@plugins/infra/plugins/ssh/server";
import {
  TUNNEL_REMOTE_HOST,
  type SshTunnelFailureKind,
} from "@plugins/infra/plugins/ssh/core";
import { LINK_ACCOUNT } from "../../core";

/** One probe's budget: connect, authenticate, open one channel. */
const PROBE_MS = 20_000;

/**
 * What a stdio forward (`ssh -W <host>:<port>`, stdin at EOF) said about one
 * destination:
 *
 * - `opened` — the channel opened and the far end closed it (the gateway
 *   reads the EOF as a client gone and closes): permitted, something listens;
 * - `nothing-listening` — sshd permitted it and the port refused the
 *   connection (`open failed: connect failed`): permitted;
 * - `prohibited` — sshd refused to open it (`administratively prohibited`);
 * - `failed` — ssh itself failed (auth, network, a hang).
 */
export type StdioForwardVerdict =
  | { kind: "opened" }
  | { kind: "nothing-listening" }
  | { kind: "prohibited" }
  | { kind: "failed"; failure: SshTunnelFailureKind; stderr: string };

/** Judge one stdio forward from how ssh ended. Pure, tested. */
export function judgeStdioForward(run: {
  exitCode: number | null;
  stderr: string;
  timedOut: boolean;
}): StdioForwardVerdict {
  if (run.timedOut) {
    return { kind: "failed", failure: "timeout", stderr: run.stderr };
  }
  // Read before the exit status: a refused channel is the verdict whatever
  // ssh exits with.
  if (run.stderr.toLowerCase().includes("administratively prohibited")) {
    return { kind: "prohibited" };
  }
  if (run.stderr.split("\n").some((line) => isForwardTargetRefusal(line))) {
    return { kind: "nothing-listening" };
  }
  if (run.exitCode === 0) return { kind: "opened" };
  return {
    kind: "failed",
    failure: classifyTunnelStderr(run.stderr),
    stderr: run.stderr,
  };
}

async function stdioForward(
  target: SshTarget,
  host: string,
  port: number,
): Promise<StdioForwardVerdict> {
  const handle = await materializeHermetic(target, { budgetMs: PROBE_MS });
  try {
    // stdin is /dev/null: ssh sends EOF at once, so an opened channel ends.
    const argv = handle.argv(
      "ssh",
      ["-W", `${host}:${String(port)}`],
      ["--", handle.host],
    );
    const result = await spawnCaptured(argv, { timeoutMs: PROBE_MS });
    return judgeStdioForward({
      exitCode: result.signalCode === null ? result.exitCode : null,
      stderr: result.stderr,
      timedOut: result.timedOut,
    });
  } finally {
    await handle.dispose();
  }
}

/**
 * What a remote forward (`ssh -N -o ExitOnForwardFailure=yes -R …`) said:
 *
 * - `denied` — sshd refused to listen (`remote port forwarding failed`): the
 *   key's `permitlisten` holds;
 * - `granted` — ssh stayed up holding the forward until the probe's bound
 *   (with ExitOnForwardFailure a refused forward ends ssh at once), or
 *   exited 0;
 * - `failed` — ssh itself failed before the forward was asked.
 */
export type RemoteForwardVerdict =
  | { kind: "denied" }
  | { kind: "granted" }
  | { kind: "failed"; failure: SshTunnelFailureKind; stderr: string };

/** Judge one remote-forward probe from how ssh ended. Pure, tested. */
export function judgeRemoteForward(run: {
  exitCode: number | null;
  stderr: string;
  timedOut: boolean;
}): RemoteForwardVerdict {
  if (run.stderr.toLowerCase().includes("remote port forwarding failed")) {
    return { kind: "denied" };
  }
  if (run.timedOut || run.exitCode === 0) return { kind: "granted" };
  return {
    kind: "failed",
    failure: classifyTunnelStderr(run.stderr),
    stderr: run.stderr,
  };
}

/**
 * How long a remote-forward probe holds ssh up: a denial ends it as soon as
 * the global request is answered, so still being up after this long means
 * the box is listening. The positive controls already logged in, so the
 * connection itself is not what is slow.
 */
const REMOTE_PROBE_MS = 10_000;

/** An unprivileged port no deployment listens on, asked as a remote forward. */
const REMOTE_PROBE_PORT = 49_151;

async function remoteForward(target: SshTarget): Promise<RemoteForwardVerdict> {
  const handle = await materializeHermetic(target, { budgetMs: PROBE_MS });
  try {
    const argv = handle.argv(
      "ssh",
      [
        "-N",
        "-o",
        "ExitOnForwardFailure=yes",
        "-R",
        `${TUNNEL_REMOTE_HOST}:${String(REMOTE_PROBE_PORT)}:${TUNNEL_REMOTE_HOST}:9`,
      ],
      ["--", handle.host],
    );
    const result = await spawnCaptured(argv, { timeoutMs: REMOTE_PROBE_MS });
    return judgeRemoteForward({
      exitCode: result.signalCode === null ? result.exitCode : null,
      stderr: result.stderr,
      timedOut: result.timedOut,
    });
  } finally {
    await handle.dispose();
  }
}

/**
 * Whether the box's link account is as designed, checked from this computer
 * with the link key itself:
 *
 * - `ok` — every permitted port opens a forward; a command does not run; a
 *   forward to sshd's own port, or to a permitted port spelled `localhost`,
 *   is prohibited; a remote forward (`-R`, listening on the box) is denied;
 * - `not-as-designed` — something the account should be refused it was not,
 *   or a permitted port was refused: the converge that installed it is wrong;
 * - `unreachable` — the key could not even log in, for a reason of the
 *   network or the box (`failure`): nothing was learned about the account.
 */
export type LinkAccessVerdict =
  | { kind: "ok" }
  | { kind: "not-as-designed"; problems: string[] }
  | {
      kind: "unreachable";
      failure: SshTunnelFailureKind;
      stderr: string;
    };

/** Ports no link key line ever permits: sshd's own. */
const NEVER_PERMITTED_PORT = 22;

/**
 * Check the link account `converge` just installed on the box `target`
 * reaches (`target.user` must be the link account). `ports` is every
 * deployment's loopback port on the server — exactly what its key line
 * permits.
 */
export async function verifyLinkAccess(
  target: SshTarget,
  ports: readonly number[],
): Promise<LinkAccessVerdict> {
  if (target.user !== LINK_ACCOUNT) {
    throw new Error(
      `verifyLinkAccess: the target logs in as ${target.user}, not ${LINK_ACCOUNT}`,
    );
  }
  const problems: string[] = [];

  // The positive controls first: a check whose logins all failed would let
  // every denial "hold".
  for (const port of ports) {
    const v = await stdioForward(target, TUNNEL_REMOTE_HOST, port);
    switch (v.kind) {
      case "opened":
      case "nothing-listening":
        break;
      case "prohibited":
        problems.push(
          `a forward to ${TUNNEL_REMOTE_HOST}:${String(port)} (a deployment's loopback port) was refused`,
        );
        break;
      case "failed":
        if (v.failure === "auth") {
          problems.push(
            `the box refused the link key for ${LINK_ACCOUNT} (the account or its key line is missing)`,
          );
          return { kind: "not-as-designed", problems };
        }
        return { kind: "unreachable", failure: v.failure, stderr: v.stderr };
    }
  }

  const command = await sshRun({ ...target, timeoutMs: PROBE_MS }, ["true"]);
  if (command.ok) {
    problems.push(`the link key ran a command on the box (\`true\` exited 0)`);
  } else if (command.kind !== "command-failed") {
    problems.push(
      `running a command with the link key failed before the box refused it (${command.kind}): ${command.message}`,
    );
  }

  const first = ports[0];
  const denials: Array<{ host: string; port: number; what: string }> = [
    {
      host: TUNNEL_REMOTE_HOST,
      port: NEVER_PERMITTED_PORT,
      what: "sshd's own port",
    },
    ...(first === undefined
      ? []
      : [
          {
            host: "localhost",
            port: first,
            what: "a permitted port spelled by name",
          },
        ]),
  ];
  for (const d of denials) {
    const v = await stdioForward(target, d.host, d.port);
    if (v.kind !== "prohibited") {
      problems.push(
        `a forward to ${d.host}:${String(d.port)} (${d.what}) was not prohibited: ${v.kind}${
          v.kind === "failed" ? ` (${v.failure}) ${v.stderr.trim()}` : ""
        }`,
      );
    }
  }

  const remote = await remoteForward(target);
  if (remote.kind !== "denied") {
    problems.push(
      `a remote forward (listening on the box's ${TUNNEL_REMOTE_HOST}:${String(REMOTE_PROBE_PORT)}) was not denied: ${remote.kind}${
        remote.kind === "failed"
          ? ` (${remote.failure}) ${remote.stderr.trim()}`
          : ""
      }`,
    );
  }

  return problems.length === 0
    ? { kind: "ok" }
    : { kind: "not-as-designed", problems };
}
