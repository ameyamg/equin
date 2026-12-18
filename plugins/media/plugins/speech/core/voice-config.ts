import { defineConfig } from "@plugins/config_v2/core";
import {
  enumField,
  type EnumFieldDef,
} from "@plugins/fields/plugins/enum/plugins/config/core";
import { speechPaceField } from "./pace-config";
import { PHONON_EN_DEFAULT_VOICE, SPEECH_VOICES } from "./voices";

const LANGUAGE_NAMES = new Intl.DisplayNames(["en"], { type: "language" });

/** Every language the catalogue speaks, in catalogue order. */
const LANGUAGES = [...new Set(SPEECH_VOICES.map((v) => v.language))];

function preferredVoiceField(language: string): EnumFieldDef {
  const voices = SPEECH_VOICES.filter((v) => v.language === language);
  const name = LANGUAGE_NAMES.of(language) ?? language;
  return enumField({
    label: `${name} voice`,
    description: `The voice replies in ${name} are read aloud in (voice mode). Also picked from the voice surface's voice menu.`,
    options: voices.map((v) => ({
      value: v.id,
      label: `${v.label} (${v.gender}, ${v.locale})`,
    })),
    default: voices.some((v) => v.id === PHONON_EN_DEFAULT_VOICE.id)
      ? PHONON_EN_DEFAULT_VOICE.id
      : voices[0]!.id,
  });
}

/**
 * How replies are read aloud (Settings → Config): the user's preferred voice
 * per language — one field per language of the catalogue, keyed by its BCP 47
 * primary subtag (2–3 letters), its options that language's voices, derived
 * from `SPEECH_VOICES` so a new voice or language needs no edit here — and
 * `pace`, the speaking pace of every voice (`speechPaceField`).
 */
const fields: Record<string, EnumFieldDef> & { pace: EnumFieldDef } = {
  ...Object.fromEntries(
    LANGUAGES.map((language) => [language, preferredVoiceField(language)]),
  ),
  pace: speechPaceField,
};
export const speechVoiceConfig = defineConfig({ fields });
