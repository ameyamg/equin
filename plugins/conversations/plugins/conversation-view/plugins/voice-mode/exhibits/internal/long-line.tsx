import { isolatedExhibit } from "@plugins/plugin-meta/plugins/exhibits/core";
import { heardLine, VoiceLineBox } from "../../web/components/voice-surface";

const WORDS =
  "Hi Claude, can you tell me the recent updates the application has made? Like what is the current state, and where is it going over the next few weeks?";

// The voice line wraps: a long turn being heard reads over several lines,
// never cut after the first (it used to ellipsize in a single-line box).
export const longLineExhibits = [
  isolatedExhibit({
    id: "voice-mode/long-line",
    label: "Voice line — a long turn being heard wraps",
    widths: [360, 720],
    render: () => {
      const line = heardLine("hearing", WORDS);
      if (!line) throw new Error("heardLine gave no line for a heard turn");
      return <VoiceLineBox line={line}>{null}</VoiceLineBox>;
    },
  }),
];
