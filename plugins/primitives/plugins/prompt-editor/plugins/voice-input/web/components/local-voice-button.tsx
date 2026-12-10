import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import type { PromptEditorActionProps } from "@plugins/primitives/plugins/prompt-editor/web";
import { PARAKEET_ENGINE } from "@plugins/media/plugins/speech/core";
import {
  useSpeechSession,
  useSpeechSetup,
  type SpeechSessionState,
} from "@plugins/media/plugins/speech/web";
import { symbol } from "@plugins/ui/plugins/icons/core";

const micIcon = symbol("mic");
const downloadIcon = symbol("download");

const ENGINE = PARAKEET_ENGINE.id;

/**
 * The mic on the on-device engine (media/speech). Until the engine's
 * dependencies are installed it is the Set up button — pressing it is the
 * opt-in that downloads them; then it starts and stops dictation sessions,
 * the words not settled yet drawn faintly beside it.
 */
export default function LocalVoiceButton({
  insertText,
}: PromptEditorActionProps) {
  const { setup, install } = useSpeechSetup(ENGINE);
  const session = useSpeechSession({ engine: ENGINE, onFinal: insertText });
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();

  switch (setup.kind) {
    case "loading":
      return (
        <IconButton
          icon={micIcon}
          label="Voice input"
          disabled
          className="text-toolbar-foreground"
        />
      );
    case "unavailable":
      return null;
    case "absent":
      return (
        <IconButton
          icon={downloadIcon}
          label="Set up on-device dictation"
          tooltip={`Set up on-device dictation: downloads ${setup.sizeHint} once, then everything runs on this Mac`}
          onMouseDown={keepFocus}
          onClick={install}
          className="text-toolbar-foreground"
        />
      );
    case "installing":
      return (
        <IconButton
          icon={downloadIcon}
          motion="pulse"
          label="Installing on-device dictation"
          tooltip={`Installing on-device dictation…${setup.line ? `\n${setup.line}` : ""}`}
          disabled
          className="text-toolbar-foreground"
        />
      );
    case "failed":
      return (
        <IconButton
          icon={downloadIcon}
          label="Retry on-device dictation setup"
          tooltip={`Setting up on-device dictation failed: ${setup.message}\nClick to retry.`}
          onMouseDown={keepFocus}
          onClick={install}
          className="text-destructive"
        />
      );
    case "ready":
      return <SessionButton {...session} keepFocus={keepFocus} />;
  }
}

function labelOf(state: SpeechSessionState): string {
  switch (state.kind) {
    case "idle":
      return "Start voice input";
    case "starting":
      return "Opening the microphone…";
    case "warming":
      return "Loading the speech model… (speak, it is recorded)";
    case "listening":
      return "Stop voice input";
    case "finishing":
      return "Transcribing the last words…";
    case "error":
      return `${state.message} — click to try again`;
  }
}

function SessionButton({
  state,
  start,
  stop,
  keepFocus,
}: {
  state: SpeechSessionState;
  start: () => void;
  stop: () => void;
  keepFocus: (e: React.MouseEvent) => void;
}) {
  const active = state.kind !== "idle" && state.kind !== "error";
  const label = labelOf(state);
  const partial =
    state.kind === "listening" || state.kind === "finishing"
      ? state.partial
      : "";
  return (
    <>
      {partial !== "" && (
        <Text
          variant="caption"
          tone="muted"
          className="max-w-40 truncate italic"
        >
          {partial}
        </Text>
      )}
      <IconButton
        icon={micIcon}
        motion={active ? "pulse" : undefined}
        label={label}
        tooltip={label}
        onMouseDown={keepFocus}
        onClick={active ? stop : start}
        aria-pressed={active}
        className={cn(
          "text-toolbar-foreground",
          active && "text-destructive bg-destructive/10",
          state.kind === "error" && "text-destructive",
        )}
      />
    </>
  );
}
