import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { useEndpointMutation } from "@plugins/infra/plugins/endpoints/web";
import {
  depsStates,
  installDepEndpoint,
  type DepRow,
} from "@plugins/infra/plugins/deps/core";
import { speechEngine, speechEngineDeps } from "../../core";

/** Whether an engine can run on this machine, read from its dependencies. */
export type SpeechSetup =
  | { kind: "loading" }
  /** Nothing to set up: every dependency is installed. */
  | { kind: "ready" }
  /**
   * Something to download: `install()` fetches `sizeHint` (what is missing,
   * not the whole engine). `update`: the user set it up before (a dependency
   * is kept) and an upgrade moved one, so this is an update, not an opt-in —
   * main installs it on its own after its next restart.
   */
  | { kind: "absent"; sizeHint: string; update: boolean }
  | { kind: "installing"; line: string | null }
  | { kind: "failed"; message: string }
  /** This page cannot reach the machine's dependencies (no machine). */
  | { kind: "unavailable" };

export function combine(
  rows: readonly DepRow[],
  engine: { deps: readonly string[]; sizeHint: string },
): SpeechSetup {
  const deps = engine.deps.map((id) => {
    const row = rows.find((r) => r.id === id);
    if (!row) throw new Error(`[speech] dependency "${id}" is not declared`);
    return row;
  });
  const states = deps.map((row) => row.state);
  const failed = states.find((s) => s.kind === "failed");
  if (failed?.kind === "failed")
    return { kind: "failed", message: failed.message };
  const installing = states.find((s) => s.kind === "installing");
  if (installing?.kind === "installing") {
    return { kind: "installing", line: installing.logTail.at(-1) ?? null };
  }
  const missing = deps.filter((row) => row.state.kind === "absent");
  if (missing.length > 0) {
    return {
      kind: "absent",
      sizeHint:
        missing.length === deps.length
          ? engine.sizeHint
          : missing.map((row) => row.sizeHint).join(" + "),
      update: deps.some((row) => row.kept),
    };
  }
  return { kind: "ready" };
}

/**
 * Whether the dependencies of `engineIds` (one engine, or several a caller
 * uses together — voice mode's ear hears with one and judges turns with
 * another) are installed, pushed live (`deps.states`), and `install()` — the
 * user's opt-in — asking for every one, which marks them kept (infra/deps
 * keeps them installed across upgrades). The install runs in infra/deps'
 * job; this only reads its progress.
 */
export function useSpeechSetup(engineIds: string | readonly string[]): {
  setup: SpeechSetup;
  install: () => void;
} {
  const engines = (typeof engineIds === "string" ? [engineIds] : engineIds).map(
    speechEngine,
  );
  const deps = [...new Set(engines.flatMap(speechEngineDeps))];
  const sizeHint = engines.map((e) => e.sizeHint).join(" + ");
  const result = useLive(depsStates);
  const mutation = useEndpointMutation(installDepEndpoint);
  const setup = foldResource(result, {
    loading: (): SpeechSetup => ({ kind: "loading" }),
    unavailable: (): SpeechSetup => ({ kind: "unavailable" }),
    error: (err): SpeechSetup => ({
      kind: "failed",
      message: err instanceof Error ? err.message : String(err),
    }),
    ready: (rows): SpeechSetup => combine(rows, { deps, sizeHint }),
  });
  const rows = foldResource(result, {
    loading: () => null,
    unavailable: () => null,
    error: () => null,
    ready: (r) => r,
  });
  function install(): void {
    if (mutation.kind === "unavailable" || rows === null) return;
    // Every dependency, the installed ones too: the install endpoint marks
    // each one kept, so a later move of any of them (the model's included)
    // is installed for the user instead of asking them to set up again. One
    // already installed at its identity is a no-op install.
    for (const id of deps) {
      const row = rows.find((r) => r.id === id);
      if (row?.state.kind !== "installing") mutation.mutate({ body: { id } });
    }
  }
  return { setup, install };
}
