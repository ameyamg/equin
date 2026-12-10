import { useConfigResult } from "@plugins/config_v2/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { lazyComponent } from "@plugins/primitives/plugins/lazy-component/web";
import type { PromptEditorActionProps } from "@plugins/primitives/plugins/prompt-editor/web";
import { voiceInputConfig } from "../../core";
import { BrowserVoiceButton } from "./browser-voice-button";

// The on-device engine's code (the microphone worklet, the session socket)
// is its own chunk: a page that never opted in never loads it.
const LocalVoiceButton = lazyComponent(() => import("./local-voice-button"), {
  fallback: null,
});

/** The mic: the engine the Voice input engine setting picks. */
export function VoiceInputButton(props: PromptEditorActionProps) {
  const config = useConfigResult(voiceInputConfig);
  const engine = foldResource(config, {
    loading: () => null,
    error: () => null,
    ready: (values) => values.engine,
  });
  if (engine === null) return null;
  return engine === "local" ? (
    <LocalVoiceButton {...props} />
  ) : (
    <BrowserVoiceButton {...props} />
  );
}
