/**
 * The speech engines the host can run — a closed list, as plain data. Every
 * engine runs in the host's one Python env (`speech-python`) from its own
 * model folder: the download its `model` dependency installs, which the
 * relay resolves and hands the host on `open`. The host's Python package
 * implements it as `equin_speech.engines.<id>`; `deps/` declares the
 * dependencies with these ids.
 */
export interface SpeechEngine {
  readonly id: string;
  readonly label: string;
  /** What a session with it does — the `open` message's `capability`. */
  readonly capability: "transcribe";
  /** The infra/deps id of its model files (a `download` dependency). */
  readonly model: string;
  /** What opting in downloads, once per machine. */
  readonly sizeHint: string;
}

export const SPEECH_PYTHON_DEP_ID = "speech-python";
export const PARAKEET_MODEL_DEP_ID = "speech-parakeet-v3";

export const PARAKEET_ENGINE = {
  id: "parakeet",
  label: "Parakeet TDT v3 (on-device)",
  capability: "transcribe",
  model: PARAKEET_MODEL_DEP_ID,
  sizeHint: "≈2.8 GB",
} as const satisfies SpeechEngine;

export const SPEECH_ENGINES: readonly SpeechEngine[] = [PARAKEET_ENGINE];

export function speechEngine(id: string): SpeechEngine {
  const engine = SPEECH_ENGINES.find((e) => e.id === id);
  if (!engine) throw new Error(`[speech] no engine "${id}"`);
  return engine;
}

/** Every infra/deps id an engine needs installed, the shared Python env first. */
export function speechEngineDeps(engine: SpeechEngine): readonly string[] {
  return [SPEECH_PYTHON_DEP_ID, engine.model];
}
