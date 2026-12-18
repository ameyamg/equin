import { useConfigResult, useSetConfig } from "@plugins/config_v2/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { speechPace, speechVoiceConfig, type SpeechPace } from "../../core";

/** The pace replies are played at: not known yet, or the pace and a way to pick another. */
export type PreferredPace =
  | { kind: "loading" }
  | {
      kind: "ready";
      pace: SpeechPace;
      /** Makes `pace` the setting, so it holds across reloads. */
      pick: (pace: SpeechPace) => void;
    };

/**
 * The speaking pace (`speechVoiceConfig`'s `pace`, the same setting Settings → Config
 * shows), read live. Not known while the document loads (it is preloaded at
 * boot, so normally known on the first render).
 */
export function usePreferredPace(): PreferredPace {
  const config = useConfigResult(speechVoiceConfig);
  const setConfig = useSetConfig(speechVoiceConfig);
  const value = foldResource(config, {
    loading: () => null,
    error: (err, stale) => {
      if (stale === undefined) throw err;
      return stale.pace;
    },
    ready: (values) => values.pace,
  });
  if (value === null) return { kind: "loading" };
  return {
    kind: "ready",
    pace: speechPace(value),
    pick: (next) => setConfig("pace", String(next)),
  };
}
