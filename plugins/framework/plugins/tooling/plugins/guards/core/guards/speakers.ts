import { defineGuard } from "../define-guard";
import { parseShell, type ShellCall } from "../parse-shell";
import type { BashInput } from "../types";
import { innerScript, MAX_INNER_DEPTH } from "../inner-script";

/**
 * Commands that play sound on the machine's output device: the user's real
 * speakers or headphones, while they work. An agent never listens, so nothing
 * it plays is for anyone; on 2026-12-18 agents testing voice mode played
 * synthetic speech through them for minutes (`afplay` of generated clips,
 * task-1797550396-fgrnr9).
 *
 * No flaw: these are the OS's own binaries, not an API of ours to change, and
 * whether a person asked to hear something cannot be derived from a command.
 * The browsers agents drive are muted where they launch (`launchChromium`,
 * infra/deps/playwright-browser); this guard covers the shell.
 */
const PLAYERS: ReadonlySet<string> = new Set([
  "afplay",
  "ffplay",
  "play", // sox
  "mpv",
  "mplayer",
  "vlc",
  "cvlc",
  "aplay",
  "paplay",
  "pw-play",
]);

const AUDIO_FILE = /\.(wav|aiff?|aifc|caf|mp3|m4a|aac|flac|ogg|opus)$/i;

/** `say` writes to a file with `-o x` / `-ox` / `--output-file[=x]`, and lists voices with `-v ?`. */
function sayIsSilent(args: string[]): boolean {
  return args.some(
    (a, i) =>
      a === "-o" ||
      (a.startsWith("-o") && a.length > 2) ||
      a.startsWith("--output-file") ||
      ((a === "-v" || a === "--voice") && args[i + 1] === "?") ||
      a === "--voice=?",
  );
}

function plays(call: ShellCall): string | undefined {
  if (PLAYERS.has(call.name)) return call.name;
  if (call.name === "say" && !sayIsSilent(call.args)) return "say";
  if (call.name === "open" && call.args.some((a) => AUDIO_FILE.test(a)))
    return "open <audio file>";
  return undefined;
}

function findPlayer(cmd: string, depth = 0): string | undefined {
  for (const call of parseShell(cmd).calls) {
    const hit = plays(call);
    if (hit) return hit;
    const inner = depth < MAX_INNER_DEPTH ? innerScript(call) : undefined;
    const nested =
      inner === undefined ? undefined : findPlayer(inner, depth + 1);
    if (nested) return nested;
  }
  return undefined;
}

export const speakersGuard = defineGuard<BashInput>({
  name: "speakers",
  matcher: "Bash",
  check(input) {
    const cmd = input.command;
    if (!cmd) return null;
    const player = findPlayer(cmd);
    if (!player) return null;
    return {
      blocked: `Playing sound blocked: ${player}.`,
      why: "It plays on the machine's real speakers, which the user is listening to while they work — and you cannot hear it.",
      hint: "Check audio from its samples, never by playing it: write it to a file (`say -o x.wav --data-format=LEI16@16000 …`, the speak self-test's `--out`), then measure it (duration, RMS, transcribe it with the local Parakeet). A browser you drive (the e2e harness, `browser_*`) never opens the audio device: its Web Audio clock and playback events still run, so assert on the frames the page received or tap an AnalyserNode.",
    };
  },
});
