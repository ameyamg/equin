import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { IconButton } from "@plugins/primitives/plugins/icon-button/web";
import type { VoiceInputProps } from "./voice-input-props";
import { useSpeechRecognition } from "./use-speech-recognition";
import { symbol } from "@plugins/ui/plugins/icons/core";

const micIcon = symbol("mic");

/** The mic on the browser's own speech service (Web Speech). */
export function BrowserVoiceButton({ show, settle }: VoiceInputProps) {
  const { isListening, error, toggle, isSupported } = useSpeechRecognition(
    settle,
    show,
  );

  if (!isSupported) return null;

  const label = isListening ? "Stop voice input" : "Start voice input";

  return (
    <IconButton
      icon={micIcon}
      motion={isListening ? "pulse" : undefined}
      label={label}
      tooltip={error ?? label}
      onMouseDown={(e) => e.preventDefault()}
      onClick={toggle}
      aria-pressed={isListening}
      // At rest the glyph wears the palette's `toolbarForeground` (the
      // inherited text colour by default), like the pane toolbar's glyphs.
      className={cn(
        "text-toolbar-foreground",
        isListening && "text-destructive bg-destructive/10",
        error && "text-destructive",
      )}
    />
  );
}
