import {
  enumField,
  type EnumFieldDef,
} from "@plugins/fields/plugins/enum/plugins/config/core";

/**
 * The paces a voice can be played at: how much faster than its own (1) the
 * page plays it, the pitch kept (`web/internal/time-stretch.ts`) and the
 * pauses between sentences shortened alike. A closed list: past 1.5× either
 * way, the stretch starts to blur syllables.
 */
export const SPEECH_PACES = [0.8, 0.9, 1, 1.1, 1.2, 1.35, 1.5] as const;
export type SpeechPace = (typeof SPEECH_PACES)[number];

/** How a pace reads in a picker: `1.2×`, the voice's own `Normal`. */
export function speechPaceLabel(pace: SpeechPace): string {
  return pace === 1 ? "Normal" : `${pace}×`;
}

/** A pace the setting holds, parsed; refused when it is not one of the list. */
export function speechPace(value: string): SpeechPace {
  const pace = SPEECH_PACES.find((p) => String(p) === value);
  if (pace === undefined) throw new Error(`[speech] no pace "${value}"`);
  return pace;
}

/**
 * The pace replies are read aloud at (the `pace` field of `speechVoiceConfig`,
 * beside the voices; also the voice surface's voice menu): one for every
 * voice. A change is heard from the next sentence on.
 */
export const speechPaceField: EnumFieldDef = enumField({
  label: "Speaking pace",
  description:
    "How fast replies are read aloud (voice mode), the voice's pitch kept. Also picked from the voice surface's voice menu.",
  options: SPEECH_PACES.map((p) => ({
    value: String(p),
    label: speechPaceLabel(p),
  })),
  default: "1",
});
