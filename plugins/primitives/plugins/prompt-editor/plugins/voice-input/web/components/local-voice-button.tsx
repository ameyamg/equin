import { useEffect } from "react";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import type { VoiceInputProps } from "./voice-input-props";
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
 * the words not settled yet drawn in the field.
 */
export default function LocalVoiceButton({ show, settle }: VoiceInputProps) {
  const { setup, install } = useSpeechSetup(ENGINE);
  const session = useSpeechSession({ engine: ENGINE, onFinal: settle });
  const partial =
    session.state.kind === "listening" || session.state.kind === "finishing"
      ? session.state.partial
      : "";
  useEffect(() => show(partial), [show, partial]);
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();
  // No speech host behind this subtree (the demo's in-browser server).
  if (session.state.kind === "unavailable") return null;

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
      // `update`: set up before, and an upgrade moved a dependency — the
      // user is not asked to opt in again (main installs it on its next
      // restart; this click does it now).
      return (
        <IconButton
          icon={downloadIcon}
          label={
            setup.update
              ? "Update on-device dictation"
              : "Set up on-device dictation"
          }
          tooltip={
            setup.update
              ? `Update on-device dictation: an upgrade changed it, downloads ${setup.sizeHint}`
              : `Set up on-device dictation: downloads ${setup.sizeHint} once, then everything runs on this Mac`
          }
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
    case "unavailable":
      return "Voice input needs this computer, and none is behind this page";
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
  const active =
    state.kind !== "idle" &&
    state.kind !== "error" &&
    state.kind !== "unavailable";
  const label = labelOf(state);
  return (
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
  );
}
