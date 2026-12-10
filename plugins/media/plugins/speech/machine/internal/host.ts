import { dirname, join } from "node:path";
import { arch, platform } from "node:process";
import { readyNow } from "@plugins/infra/plugins/deps/deps";
import { downloadedFile } from "@plugins/infra/plugins/deps/plugins/download/deps";
import { REPO_ROOT } from "@plugins/infra/plugins/paths/plugins/repo-root/core";
import { runtimeNamespace } from "@plugins/infra/plugins/runtime-identity/core";
import {
  defineDaemon,
  type SupervisedDaemonInstance,
} from "@plugins/infra/plugins/spawn/plugins/daemon/server";
import { armAwakeDeadline } from "@plugins/packages/plugins/deadline/core";
import { speechEngine, type SpeechErrorKind } from "../../core";
import { speechHostDir } from "../../data-dirs";
import {
  parakeetModelDep,
  PARAKEET_MODEL_CONFIG_FILE,
  speechPythonDep,
} from "../../deps";

/**
 * The backend's half of the speech host: start this backend's Python host
 * (`python/equin_speech/server.py`) on a session's first open, once the
 * engine's dependencies are installed. Nothing starts at boot, and nothing
 * here installs: a missing dependency is `needs-setup`, which the page turns
 * into its Set up affordance (the user's opt-in).
 *
 * One host per backend, a child of it: it dies with the backend, and exits on
 * its own 10 minutes after its last session (`--idle-exit-s`), returning the
 * model's memory. The next session starts it again.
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
    "The local speech host: a Python/MLX process that turns microphone audio into text on this machine (Parakeet TDT v3). Started by the first voice-input session once the user set it up; exits 10 min after its last session.",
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

export function speechSocketPath(): string {
  return speechHostDir.file(`${runtimeNamespace()}.sock`);
}

interface Host {
  instance: SupervisedDaemonInstance;
  listening: Promise<void>;
}

let host: Host | null = null;

/** This backend's host, listening — started when there is none. */
export async function ensureSpeechHost(engineId: string): Promise<void> {
  if (platform !== "darwin" || arch !== "arm64") {
    throw new SpeechUnavailableError(
      "unsupported",
      "On-device speech runs on macOS with Apple Silicon only.",
    );
  }
  const engine = speechEngine(engineId);
  if (engine.id !== "parakeet") {
    throw new SpeechUnavailableError(
      "failed",
      `The speech host has no launcher for engine "${engine.id}".`,
    );
  }
  const python = await readyNow(speechPythonDep);
  const model = await readyNow(parakeetModelDep);
  if (python.kind !== "ready" || model.kind !== "ready") {
    throw new SpeechUnavailableError(
      "needs-setup",
      `${engine.label} is not set up on this machine (${engine.sizeHint} to download).`,
    );
  }
  await speechHostDir.ensure();
  host ??= startHost(
    join(python.ready.dir, "bin", "python"),
    dirname(downloadedFile(model.ready, PARAKEET_MODEL_CONFIG_FILE)),
  );
  await host.listening;
}

function startHost(pythonBin: string, parakeetDir: string): Host {
  const projectDir = join(REPO_ROOT, PROJECT);
  let markListening = (): void => {};
  let markFailed = (_err: Error): void => {};
  const listening = new Promise<void>((resolve, reject) => {
    markListening = resolve;
    markFailed = reject;
  });
  const stderrTail: string[] = [];
  const instance = speechHostDaemon.spawnProcess({
    argv: [
      pythonBin,
      "-m",
      "equin_speech.server",
      "--socket",
      speechSocketPath(),
      "--engine",
      `parakeet=${parakeetDir}`,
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
  return { instance, listening };
}

/** Stop this backend's host (backend shutdown). */
export async function stopSpeechHost(): Promise<void> {
  const h = host;
  host = null;
  await h?.instance.stop();
}
