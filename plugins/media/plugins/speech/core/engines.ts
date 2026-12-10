/**
 * The speech engines the host can run — a closed list, as plain data. Each
 * names the dependencies (infra/deps ids) that must be installed before it
 * runs; the host's Python package implements it as
 * `equin_speech.engines.<id>`. `deps/` declares those dependencies with
 * these ids.
 */
export interface SpeechEngine {
  readonly id: string;
  readonly label: string;
  /** Every infra/deps id the engine needs, the shared Python env first. */
  readonly deps: readonly string[];
  /** What opting in downloads, once per machine. */
  readonly sizeHint: string;
}

export const SPEECH_PYTHON_DEP_ID = "speech-python";
export const PARAKEET_MODEL_DEP_ID = "speech-parakeet-v3";

export const PARAKEET_ENGINE = {
  id: "parakeet",
  label: "Parakeet TDT v3 (on-device)",
  deps: [SPEECH_PYTHON_DEP_ID, PARAKEET_MODEL_DEP_ID],
  sizeHint: "≈2.8 GB",
} as const satisfies SpeechEngine;

export const SPEECH_ENGINES: readonly SpeechEngine[] = [PARAKEET_ENGINE];

export function speechEngine(id: string): SpeechEngine {
  const engine = SPEECH_ENGINES.find((e) => e.id === id);
  if (!engine) throw new Error(`[speech] no engine "${id}"`);
  return engine;
}
