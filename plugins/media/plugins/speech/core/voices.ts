import { speakEngine, type SpeakEngine } from "./engines";

/**
 * The voices a page can speak in — a closed list, as plain data. A speak
 * session is opened for a voice, never an engine: the relay resolves the
 * voice's engine and model folder, and the host loads `engineVoice` from that
 * folder. Adding a voice of an existing engine is one entry here plus its
 * file in the engine's model dependency; a new language or model is an
 * engine entry (`core/engines.ts`), its dependency and its Python module.
 */
export interface SpeechVoice {
  readonly id: string;
  /** What a voice picker shows. */
  readonly label: string;
  /** The `speak` engine that says it (`SPEECH_ENGINES`). */
  readonly engine: string;
  /** The language it speaks: a BCP 47 primary language subtag (`en`, `fr`). */
  readonly language: string;
  /** The speaker's grammatical gender, for languages that mark it. */
  readonly gender: "female" | "male";
  /**
   * The engine's own name for the voice: for Phonon, a voice file in its
   * model folder (a bare name would make mlx-audio fetch it from the hub).
   */
  readonly engineVoice: string;
}

export const PHONON_EN_DEFAULT_VOICE = {
  id: "phonon-en-default",
  label: "Phonon (English)",
  engine: "phonon",
  language: "en",
  // Measured: median pitch 110–122 Hz over three sentences.
  gender: "male",
  engineVoice: "default-voice.safetensors",
} as const satisfies SpeechVoice;

export const SPEECH_VOICES: readonly SpeechVoice[] = [PHONON_EN_DEFAULT_VOICE];

export function speechVoice(id: string): SpeechVoice {
  const voice = SPEECH_VOICES.find((v) => v.id === id);
  if (!voice) throw new Error(`[speech] no voice "${id}"`);
  return voice;
}

/** The engine that says `voice`. */
export function voiceEngine(voice: SpeechVoice): SpeakEngine {
  return speakEngine(voice.engine);
}

/** Every voice that speaks `language` (a BCP 47 primary subtag), in list order. */
export function speechVoicesFor(language: string): readonly SpeechVoice[] {
  return SPEECH_VOICES.filter((v) => v.language === language);
}
