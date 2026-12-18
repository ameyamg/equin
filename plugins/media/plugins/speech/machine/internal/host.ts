import { createHash } from "node:crypto";
import { join } from "node:path";
import { arch, pid, platform } from "node:process";
import { readyNow } from "@plugins/infra/plugins/deps/deps";
import { REPO_ROOT } from "@plugins/infra/plugins/paths/plugins/repo-root/core";
import {
  defineDaemon,
  type SupervisedDaemonInstance,
} from "@plugins/infra/plugins/spawn/plugins/daemon/server";
import { armAwakeDeadline } from "@plugins/packages/plugins/deadline/core";
import type { SpeechEngine, SpeechErrorKind } from "../../core";
import { speechHostDir } from "../../data-dirs";
import { speechModelDeps, speechPythonDep } from "../../deps";

/**
 * The backend's half of the speech host: start this backend's Python host
 * (`python/equin_speech/server.py`) on a session's first open, once the
 * engine's dependencies are installed, and name the engine's model folder for
 * the session's `open`. The host is engine-agnostic: it loads an engine on
 * the first session naming it, so nothing here knows any engine. Nothing
 * starts at boot, and nothing here installs: a missing dependency is
 * `needs-setup`, which the page turns into its Set up affordance (the user's
 * opt-in).
 *
 * One host per backend and Python env, a child of the backend: it dies with
 * the backend, and exits on its own 10 minutes after its last session
 * (`--idle-exit-s`), returning the model's memory. The next session starts it
 * again. A host runs the env it was started with: when the env moves (an
 * engine set up that adds packages, an upgrade), the next session starts a
 * new host on the new env — its own socket and daemon instance — and the old
 * one finishes its sessions and idles out, so no session is cut and none runs
 * on an env that lacks its engine's packages.
 */

/** The host must say it listens within this, or the start failed. */
const START_MS = 60_000;
/** How long the host stays up with no session, in seconds. */
const IDLE_EXIT_S = 600;
/** The line the host prints on stderr once its socket accepts connections. */
const LISTENING_LINE = "equin-speech: listening";
const PROJECT = "plugins/media/plugins/speech/python";

export const speechHostDaemon = defineDaemon({
  name: "speech.host",
  description:
    "The local speech host: a Python/MLX process running the on-device speech engines (Parakeet TDT v3: microphone audio to text), each loaded by the first session that names it. Started by the first speech session once the user set it up; exits 10 min after its last session.",
  startedBy: "on-demand",
  where: "every-worktree",
  restart: { kind: "never" },
  // It holds a loaded model, nothing its code cannot rebuild.
  onCodeAdopted: "stop",
});

/** A session that cannot reach a host, and why — the page acts on `kind`. */
export class SpeechUnavailableError extends Error {
  constructor(
    readonly kind: SpeechErrorKind,
    message: string,
  ) {
    super(message);
  }
}

/** A short, path-safe name for the env a host runs (its installed folder). */
function envKey(pythonDir: string): string {
  return createHash("sha256").update(pythonDir).digest("hex").slice(0, 12);
}

interface Host {
  /** The `speech-python` folder it runs. */
  pythonDir: string;
  socketPath: string;
  instance: SupervisedDaemonInstance;
  listening: Promise<void>;
}

/** The host new sessions go to: the one on the current env. */
let host: Host | null = null;
/** Hosts on an env that moved, finishing their sessions until they idle out. */
const retiring = new Set<Host>();

/**
 * Ready a session on `engines` (the session's engine, then any it names
 * beside it — a transcribe session's turn engine): this backend's host
 * listening (started when there is none) and the folder each engine's model
 * is installed in, in the same order, which the session's `open` hands the
 * host.
 */
export async function prepareSpeechSession(
  engines: readonly [SpeechEngine, ...SpeechEngine[]],
): Promise<{ modelDirs: string[]; socketPath: string }> {
  if (platform !== "darwin" || arch !== "arm64") {
    throw new SpeechUnavailableError(
      "unsupported",
      "On-device speech runs on macOS with Apple Silicon only.",
    );
  }
  const notSetUp = (engine: SpeechEngine): SpeechUnavailableError =>
    new SpeechUnavailableError(
      "needs-setup",
      `${engine.label} is not set up on this machine (${engine.sizeHint} to download).`,
    );
  const python = await readyNow(speechPythonDep);
  if (python.kind !== "ready") throw notSetUp(engines[0]);
  const modelDirs: string[] = [];
  for (const engine of engines) {
    const modelDep = speechModelDeps.find((d) => d.id === engine.model);
    if (!modelDep) {
      throw new Error(
        `[speech] engine "${engine.id}" names model dependency "${engine.model}", which deps/ does not declare`,
      );
    }
    const model = await readyNow(modelDep);
    if (model.kind !== "ready") throw notSetUp(engine);
    modelDirs.push(model.ready.dir);
  }
  await speechHostDir.ensure();
  const pythonDir = python.ready.dir;
  if (host && host.pythonDir !== pythonDir) {
    console.error(
      `[speech] the speech env moved (${host.pythonDir} → ${pythonDir}): new sessions go to a host on it; the old one idles out`,
    );
    retiring.add(host);
    host = null;
  }
  host ??= startHost(pythonDir);
  const current = host;
  await current.listening;
  return { modelDirs, socketPath: current.socketPath };
}

function startHost(pythonDir: string): Host {
  const key = envKey(pythonDir);
  // Per backend PROCESS (its pid), not per namespace: a hot restart runs the
  // new backend beside the old one, and each starts its own host. On one
  // shared `<namespace>-<env>` path the new host took the file over and the
  // old one, exiting with its backend, unlinked it — leaving the new host
  // unreachable (task-1797622991-pj1suu). The pid alone is unique on the
  // machine and keeps the path well under the 104-byte socket limit.
  const socketPath = speechHostDir.file(`${pid}-${key}.sock`);
  const projectDir = join(REPO_ROOT, PROJECT);
  let markListening = (): void => {};
  let markFailed = (_err: Error): void => {};
  const listening = new Promise<void>((resolve, reject) => {
    markListening = resolve;
    markFailed = reject;
  });
  const stderrTail: string[] = [];
  const instance = speechHostDaemon.spawnProcess({
    instance: key,
    argv: [
      join(pythonDir, "bin", "python"),
      "-m",
      "equin_speech.server",
      "--socket",
      socketPath,
      "--idle-exit-s",
      String(IDLE_EXIT_S),
    ],
    cwd: projectDir,
    env: {
      ...process.env,
      // The source runs from this checkout against the shared env (as
      // infra/deps' runPython does).
      PYTHONPATH: projectDir,
      PYTHONUNBUFFERED: "1",
      PYTHONDONTWRITEBYTECODE: "1",
      HF_HUB_OFFLINE: "1",
    },
    onStderrLine(line) {
      if (line.trim() === LISTENING_LINE) {
        markListening();
        return;
      }
      stderrTail.push(line);
      if (stderrTail.length > 30) stderrTail.shift();
      console.error(`[speech-host] ${line}`);
    },
    onState(t) {
      if (t.state !== "exited" && t.state !== "stopped") return;
      // An idle exit, a crash or a stop: the next session starts a new one.
      if (host?.instance === instance) host = null;
      for (const h of retiring) if (h.instance === instance) retiring.delete(h);
      markFailed(
        new SpeechUnavailableError(
          "failed",
          `The speech host exited before listening.\n${stderrTail.join("\n")}`,
        ),
      );
      if (t.state === "exited") void instance.stop();
    },
  });
  const cancel = armAwakeDeadline(START_MS, () => {
    markFailed(
      new SpeechUnavailableError(
        "failed",
        `The speech host did not listen within ${START_MS / 1000}s.\n${stderrTail.join("\n")}`,
      ),
    );
    void instance.stop();
  });
  void listening.then(cancel, cancel);
  return { pythonDir, socketPath, instance, listening };
}

/** Stop this backend's hosts (backend shutdown). */
export async function stopSpeechHost(): Promise<void> {
  const all = [...(host ? [host] : []), ...retiring];
  host = null;
  retiring.clear();
  await Promise.all(all.map((h) => h.instance.stop()));
}
