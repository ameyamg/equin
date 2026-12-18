import { describe, expect, test } from "bun:test";
import { createContext } from "../context";
import type { Verdict } from "../types";
import { speakersGuard } from "./speakers";

function verdict(command: string): Verdict {
  return speakersGuard.check({ command }, createContext("/tmp")) as Verdict;
}

const blocks = (command: string) => verdict(command).kind === "deny";

describe("speakers guard", () => {
  describe("blocked", () => {
    test.each([
      ["afplay", "afplay out.wav"],
      ["afplay at volume 0 still opens the device", "afplay -v 0 out.wav"],
      ["afplay by a relative path", "./bin/afplay x.aiff"],
      ["say to the speakers", `say "hello there"`],
      ["say with a voice", `say -v Samantha "hello"`],
      ["ffplay", "ffplay -nodisp -autoexit a.wav"],
      ["sox play", "play a.wav"],
      ["mpv", "mpv a.mp3"],
      ["open of an audio file", "open ./clip.wav"],
      ["in the background", "afplay a.wav &"],
      ["later in a chain", "say -o a.aiff hi && afplay a.aiff"],
      ["behind nohup", "nohup afplay a.wav &"],
      ["bash -c", `bash -c "afplay a.wav"`],
      ["eval", `eval "say hi"`],
    ])("%s", (_label, command) => {
      expect(blocks(command)).toBe(true);
    });
  });

  describe("allowed", () => {
    test.each([
      ["say to a file", `say -o a.aiff "hello"`],
      ["say to a file, attached", `say -oa.aiff "hello"`],
      [
        "say to a file with a format",
        `say -v Daniel -o stop.wav --data-format=LEI16@24000 "Stop."`,
      ],
      ["say --output-file=", `say --output-file=a.aiff hi`],
      ["listing voices", `say -v '?'`],
      ["afconvert", "afconvert -f WAVE -d LEI16@16000 a.aiff a.wav"],
      ["ffmpeg", "ffmpeg -i a.wav -ar 16000 b.wav"],
      ["ffprobe", "ffprobe a.wav"],
      ["the name as an echo argument", "echo afplay"],
      ["searching for it", "rg afplay plugins/"],
      ["open a URL", "open http://x.localhost:9000"],
      [
        "a heredoc body that mentions it",
        "cat > n.md <<'EOF'\nafplay a.wav\nEOF",
      ],
    ])("%s", (_label, command) => {
      expect(blocks(command)).toBe(false);
    });
  });
});
