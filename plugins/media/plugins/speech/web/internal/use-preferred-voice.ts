import { useConfigResult, useSetConfig } from "@plugins/config_v2/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { speechVoice, speechVoiceConfig, type SpeechVoice } from "../../core";

/** The user's voice for a language: not known yet, or the voice and a way to pick another. */
export type PreferredVoice =
  | { kind: "loading" }
  | {
      kind: "ready";
      voice: SpeechVoice;
      /** Makes `id` (a voice of the same language) the preferred one — the setting, so it holds across reloads. */
      pick: (id: string) => void;
    };

/**
 * The preferred voice for `language` (a BCP 47 primary subtag the catalogue
 * speaks), read live from `speechVoiceConfig` — the same setting Settings →
 * Config shows. Not known while the document loads (it is preloaded at boot,
 * so normally known on the first render): a caller opens no voice then.
 */
export function usePreferredVoice(language: string): PreferredVoice {
  const config = useConfigResult(speechVoiceConfig);
  const setConfig = useSetConfig(speechVoiceConfig);
  const id = foldResource(config, {
    loading: () => null,
    error: (err, stale) => {
      if (stale === undefined) throw err;
      return stale[language] ?? null;
    },
    ready: (values) => values[language] ?? null,
  });
  if (id === null) return { kind: "loading" };
  const voice = speechVoice(id);
  if (voice.language !== language) {
    throw new Error(
      `[speech] the ${language} voice setting names "${id}", a ${voice.language} voice`,
    );
  }
  return {
    kind: "ready",
    voice,
    pick: (next) => {
      if (speechVoice(next).language !== language) {
        throw new Error(`[speech] "${next}" does not speak ${language}`);
      }
      setConfig(language, next);
    },
  };
}
