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
  /** What a voice picker shows: the speaker's name. */
  readonly label: string;
  /** The `speak` engine that says it (`SPEECH_ENGINES`). */
  readonly engine: string;
  /** The language it speaks: a BCP 47 primary language subtag (`en`, `fr`). */
  readonly language: string;
  /** Its accent: a BCP 47 language-region tag (`en-US`, `en-GB`). */
  readonly locale: string;
  /** The speaker's grammatical gender, for languages that mark it. */
  readonly gender: "female" | "male";
  /**
   * The engine's own name for the voice: for Phonon, a voice file in its
   * model folder (a bare name would make mlx-audio fetch it from the hub).
   */
  readonly engineVoice: string;
}

/**
 * A voice of Gradium's catalogue (`gradium/phonon-voices`, Apache 2.0), said
 * by Phonon 31M English: its file is `<Gradium voice id>.safetensors`, which
 * the model dependency downloads beside the model (`deps/`, sha256-pinned).
 */
function phononVoice(
  label: string,
  locale: "en-US" | "en-GB",
  gender: SpeechVoice["gender"],
  gradiumId: string,
): SpeechVoice {
  return {
    id: `phonon-en-${label.toLowerCase()}`,
    label,
    engine: "phonon",
    language: "en",
    locale,
    gender,
    engineVoice: `${gradiumId}.safetensors`,
  };
}

/**
 * The voice voice mode starts in until the user picks another: Gradium's
 * Reuben (en-GB, male) — the model's own `default-voice.safetensors` is his
 * embedding, byte for byte.
 */
export const PHONON_EN_DEFAULT_VOICE = {
  id: "phonon-en-reuben",
  label: "Reuben",
  engine: "phonon",
  language: "en",
  locale: "en-GB",
  gender: "male",
  engineVoice: "default-voice.safetensors",
} as const satisfies SpeechVoice;

/**
 * A curated dozen of Gradium's 30 English voices, three per accent and
 * gender: the calm, clear ones for reading replies aloud (not the ones
 * described as bubbly, theatrical or high-energy, nor the 12 fantasy
 * characters). Each costs 256 KB of setup; the cap is the picker's length.
 */
export const SPEECH_VOICES: readonly SpeechVoice[] = [
  phononVoice("Hadley", "en-US", "female", "bXwrkHhURL1VFJdG"),
  phononVoice("Everly", "en-US", "female", "vjFyp2BcCyTlUmYb"),
  phononVoice("Harper", "en-US", "female", "4SZHfMpw-p46Ywgs"),
  phononVoice("Preston", "en-US", "male", "qIxlZ7Ei8KvWlyQH"),
  phononVoice("Trevor", "en-US", "male", "0zLApsZfVLLNaEGl"),
  phononVoice("Miles", "en-US", "male", "d9XCyhjo4JhkHF1d"),
  phononVoice("Bryony", "en-GB", "female", "gfP44RlHwr2kEwk7"),
  phononVoice("Maeve", "en-GB", "female", "6PWnV0Nq4wu7RVBT"),
  phononVoice("Tilly", "en-GB", "female", "4rdlkbxRv4m3UQTW"),
  PHONON_EN_DEFAULT_VOICE,
  phononVoice("Edwin", "en-GB", "male", "zUCxzrOrugTSis03"),
  phononVoice("Hugh", "en-GB", "male", "YyKcxPG7iIgS3jsK"),
];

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
