import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { ConfigV2 } from "@plugins/config_v2/web";
import { speechVoiceConfig } from "../core";

export {
  SpeechSettleAbandonedError,
  useSpeechSession,
} from "./internal/use-speech-session";
export type { SpeechSessionState } from "./internal/use-speech-session";
export { useSpeakSession } from "./internal/use-speak-session";
export type {
  SpeakingNow,
  SpeakSessionState,
  SpeakStopped,
  SpokenSentence,
} from "./internal/use-speak-session";
export { useSpeechSetup } from "./internal/use-speech-setup";
export { usePreferredVoice } from "./internal/use-preferred-voice";
export type { PreferredVoice } from "./internal/use-preferred-voice";
export { usePreferredPace } from "./internal/use-preferred-pace";
export type { PreferredPace } from "./internal/use-preferred-pace";
export type { SpeechSetup } from "./internal/use-speech-setup";

export default {
  description:
    "The local speech host, page half. useSpeechSetup(engine): whether the engine's dependencies are installed (pushed live from deps.states) and install() — the user's opt-in, which downloads them once per machine. useSpeechSession({ engine, onFinal }): one speech-to-text session — start() opens the microphone (an AudioWorklet, resampled to 16 kHz PCM) and the session's one-shot socket (a session lost before it listens is an error; one whose link drops later — a backend restart — opens one new session on the same microphone, its draft kept and what was said meanwhile held, the state saying reconnecting), settled text goes to onFinal, settle() makes everything said so far final while listening goes on, with a turn engine judge(from) answers whether the turn since that sample sounds finished (Smart Turn, on-device), stop() waits for the last words. useSpeakSession({ voice, onPlayed }): one text-to-speech session in a catalogue voice — start() (in the user's gesture) opens playback at the voice's rate and the one-shot socket (a link dropped after ready opens one new session on the same playback: whole sentences play on, the rest is said again from its start), say(text) queues one sentence and returns its id, each played as the voice makes it with a pause between sentences; the state says which sentence is playing, how far, what waits, and when the voice stalls (generating slower than it speaks); stop() silences at once and says what was heard; duck(on) turns it down while a caller decides whether the user is talking; end() says the rest, then closes. Nothing loads or connects before start(). usePreferredVoice(language): the user's voice for a language (the speechVoiceConfig setting, Settings → Config) and pick(id) to change it. usePreferredPace(): the pace replies are played at (the pace field of speechVoiceConfig), passed to useSpeakSession({ pace }) — speech time-stretched at its pitch, pauses shortened alike, heard from the next sentence on.",
  contributions: [ConfigV2.WebRegister({ descriptor: speechVoiceConfig })],
} satisfies PluginDefinition;
