import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { useEndpointMutation } from "@plugins/infra/plugins/endpoints/web";
import {
  depsStates,
  installDepEndpoint,
  type DepRow,
} from "@plugins/infra/plugins/deps/core";
import { speechEngine } from "../../core";

/** Whether an engine can run on this machine, read from its dependencies. */
export type SpeechSetup =
  | { kind: "loading" }
  /** Nothing to set up: every dependency is installed. */
  | { kind: "ready" }
  /** Not opted in yet: `install()` downloads `sizeHint`, once per machine. */
  | { kind: "absent"; sizeHint: string }
  | { kind: "installing"; line: string | null }
  | { kind: "failed"; message: string }
  /** This page cannot reach the machine's dependencies (no machine). */
  | { kind: "unavailable" };

function combine(
  rows: readonly DepRow[],
  ids: readonly string[],
  sizeHint: string,
): SpeechSetup {
  const states = ids.map((id) => {
    const row = rows.find((r) => r.id === id);
    if (!row) throw new Error(`[speech] dependency "${id}" is not declared`);
    return row.state;
  });
  const failed = states.find((s) => s.kind === "failed");
  if (failed?.kind === "failed")
    return { kind: "failed", message: failed.message };
  const installing = states.find((s) => s.kind === "installing");
  if (installing?.kind === "installing") {
    return { kind: "installing", line: installing.logTail.at(-1) ?? null };
  }
  if (states.some((s) => s.kind === "absent"))
    return { kind: "absent", sizeHint };
  return { kind: "ready" };
}

/**
 * Whether `engineId`'s dependencies are installed, pushed live (`deps.states`),
 * and `install()` — the user's opt-in — asking for every missing one. The
 * install runs in infra/deps' job; this only reads its progress.
 */
export function useSpeechSetup(engineId: string): {
  setup: SpeechSetup;
  install: () => void;
} {
  const engine = speechEngine(engineId);
  const result = useLive(depsStates);
  const mutation = useEndpointMutation(installDepEndpoint);
  const setup = foldResource(result, {
    loading: (): SpeechSetup => ({ kind: "loading" }),
    unavailable: (): SpeechSetup => ({ kind: "unavailable" }),
    error: (err): SpeechSetup => ({
      kind: "failed",
      message: err instanceof Error ? err.message : String(err),
    }),
    ready: (rows): SpeechSetup => combine(rows, engine.deps, engine.sizeHint),
  });
  const rows = foldResource(result, {
    loading: () => null,
    unavailable: () => null,
    error: () => null,
    ready: (r) => r,
  });
  function install(): void {
    if (mutation.kind === "unavailable" || rows === null) return;
    for (const id of engine.deps) {
      const row = rows.find((r) => r.id === id);
      if (row?.state.kind === "absent" || row?.state.kind === "failed") {
        mutation.mutate({ body: { id } });
      }
    }
  }
  return { setup, install };
}
