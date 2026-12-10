import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";

export { useSpeechSession } from "./internal/use-speech-session";
export type { SpeechSessionState } from "./internal/use-speech-session";
export { useSpeechSetup } from "./internal/use-speech-setup";
export type { SpeechSetup } from "./internal/use-speech-setup";

export default {
  description:
    "The local speech host, page half. useSpeechSetup(engine): whether the engine's dependencies are installed (pushed live from deps.states) and install() — the user's opt-in, which downloads them once per machine. useSpeechSession({ engine, onFinal }): one speech-to-text session — start() opens the microphone (an AudioWorklet, resampled to 16 kHz PCM) and the session socket, settled text goes to onFinal, stop() waits for the last words. Nothing loads or connects before start().",
  contributions: [],
} satisfies PluginDefinition;
