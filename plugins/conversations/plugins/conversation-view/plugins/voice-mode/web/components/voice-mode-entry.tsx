import { conversationPane } from "@plugins/conversations/plugins/conversation-view/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import type { PromptEditorActionProps } from "@plugins/primitives/plugins/prompt-editor/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import {
  showVoiceSurface,
  turnOnVoiceMode,
  useVoiceModeOn,
} from "../internal/voice-mode-store";

const waveIcon = symbol("graphic-eq");

/**
 * The entry beside the dictation mic: turns voice mode on (the press starts
 * the voice), or — on, while typing — brings the voice surface back.
 */
export function VoiceModeEntry(_: PromptEditorActionProps) {
  const { convId } = conversationPane.useParams();
  const on = useVoiceModeOn(convId);
  const label = on ? "Back to voice mode" : "Voice mode — talk with the agent";
  return (
    <IconButton
      icon={waveIcon}
      label={label}
      tooltip={label}
      aria-pressed={on}
      onClick={() => (on ? showVoiceSurface(convId) : turnOnVoiceMode(convId))}
      className={cn(
        "text-toolbar-foreground",
        on && "text-primary-text bg-primary/10",
      )}
    />
  );
}
