import { useEffect } from "react";
import {
  useSpeechSetup,
  usePreferredVoice,
} from "@plugins/media/plugins/speech/web";
import { PHONON_EN_DEFAULT_VOICE } from "@plugins/media/plugins/speech/core";
import { Button, cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { EAR_ENGINES } from "../internal/use-voice-listening";
import { REPLY_LANGUAGE, combineSetup } from "../internal/use-voice-mode";
import {
  dispatchVoiceStart,
  startVoiceConversation,
  useVoiceStartEar,
  useVoiceStartState,
  voiceStartState,
  type VoiceStartLaunch,
} from "../internal/voice-start-store";
import {
  Soft,
  VoiceLineBox,
  VoiceSetup,
  heardLine,
  type VoiceLine,
} from "./voice-surface";

const waveIcon = symbol("graphic-eq");
const keyboardIcon = symbol("keyboard");
const closeIcon = symbol("close");

/**
 * The wave beside a new-task composer's mic: one press starts a conversation
 * by voice — what the user says is the task's first message, sent
 * hands-free, and the conversation opens with voice mode on. `launch` files
 * and starts the task with that turn, with the composer's own options.
 */
export function VoiceStartButton({
  launch,
  disabled = false,
}: {
  launch: VoiceStartLaunch;
  /** The composer cannot launch now (it says why itself). */
  disabled?: boolean;
}) {
  const label = "Voice mode — start an agent by talking";
  return (
    <IconButton
      icon={waveIcon}
      label={label}
      tooltip={label}
      disabled={disabled}
      onClick={() => startVoiceConversation(launch)}
      className={cn("text-toolbar-foreground")}
    />
  );
}

/** Whether a start by voice is under way (the composer draws `VoiceStartSurface` in its place). */
export function useVoiceStarting(): boolean {
  return useVoiceStartState().phase !== "off";
}

/**
 * The voice surface in the composer's place while a start by voice runs:
 * first use (dictation and the voice downloaded), listening for the task,
 * the user's words as they come, then the agent being started. Type instead
 * hands what was heard to the composer's draft. Unmounted before the task
 * launches (the composer left), the start ends: no microphone stays open
 * unseen.
 */
export function VoiceStartSurface({
  onType,
}: {
  /** Put these words in the composer's draft (the start is over). */
  onType: (words: string) => void;
}) {
  const state = useVoiceStartState();
  const ear = useVoiceStartEar();
  const preferred = usePreferredVoice(REPLY_LANGUAGE);
  const voice =
    preferred.kind === "ready" ? preferred.voice : PHONON_EN_DEFAULT_VOICE;
  const earSetup = useSpeechSetup(EAR_ENGINES);
  const voiceSetup = useSpeechSetup(voice.engine);
  const setups = {
    voice:
      preferred.kind === "ready"
        ? voiceSetup.setup
        : { kind: "loading" as const },
    ear: earSetup.setup,
  };
  const setup = combineSetup(setups.voice, setups.ear);

  useEffect(
    () => () => {
      // Left before the task launched: nothing will hear the user here.
      const { phase } = voiceStartState();
      if (phase === "hearing" || phase === "failed")
        dispatchVoiceStart({ kind: "cancel" });
    },
    [],
  );

  const end = (): void => void dispatchVoiceStart({ kind: "cancel" });
  if (setup.kind !== "ready")
    return (
      <VoiceSetup
        setup={setup}
        setups={setups}
        install={() => {
          if (setups.voice.kind !== "ready") voiceSetup.install();
          if (setups.ear.kind !== "ready") earSetup.install();
        }}
        language={voice.language}
        onEnd={end}
      />
    );

  const line = startLine(state, ear);
  const typed =
    state.phase === "failed"
      ? state.words
      : state.phase === "launching" || state.phase === "opened"
        ? null
        : ear.heard;
  return (
    <VoiceLineBox line={line}>
      {typed !== null && (
        <IconButton
          icon={keyboardIcon}
          label="Type instead"
          tooltip="Type instead — what was heard goes in the prompt"
          onClick={() => {
            dispatchVoiceStart({ kind: "cancel" });
            onType(typed);
          }}
        />
      )}
      <Fill />
      <Button variant="secondary" onClick={end}>
        <Icon icon={closeIcon} />
        End
      </Button>
    </VoiceLineBox>
  );
}

function startLine(
  state: ReturnType<typeof useVoiceStartState>,
  ear: ReturnType<typeof useVoiceStartEar>,
): VoiceLine {
  if (state.phase === "failed")
    return {
      tone: "warn",
      who: "Couldn't start",
      caption: (
        <>
          {state.words} <Soft>— {state.message}</Soft>
        </>
      ),
    };
  if (ear.session.kind === "error")
    return {
      tone: "warn",
      who: "Not listening",
      caption: <Soft>{ear.session.message}</Soft>,
    };
  const you = heardLine(ear.phase, ear.heard);
  if (you) return you;
  if (state.phase === "launching" || state.phase === "opened")
    return {
      tone: "working",
      who: "Starting",
      caption: (
        <Soft>
          {state.phase === "launching"
            ? "Filing the task"
            : "Opening the conversation"}
        </Soft>
      ),
    };
  if (ear.session.kind === "unavailable")
    return {
      tone: "warn",
      who: "Not available",
      caption: (
        <Soft>
          The voice needs this computer, and none is behind this page.
        </Soft>
      ),
    };
  if (ear.session.kind !== "listening")
    return {
      tone: "working",
      who: "Starting",
      caption: <Soft>Opening the microphone</Soft>,
    };
  return {
    tone: "listening",
    who: "Listening",
    caption: <Soft>Say what the agent should do</Soft>,
  };
}
