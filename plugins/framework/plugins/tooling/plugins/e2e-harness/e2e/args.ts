/**
 * Argv parsing for e2e scripts.
 *
 * Replaces the byte-identical `arg(name, fallback)` copy that lived in 22 of the
 * 29 scripts, plus the three divergent missing-argument endings (`exit(1)`,
 * `exit(2)`, and one that silently defaulted).
 *
 * # Both spellings, because a flag we cannot see is a flag we drop
 *
 * `--name value` and `--name=value` are the same flag. Reading only the first
 * is not a missing convenience: `indexOf("--composition")` answers "absent" to
 * `--composition=sonata`, so the run does not refuse, does not warn, and does
 * not target what it was told to — it targets this checkout's own app and
 * prints ALL CHECKS PASSED. For a *deploy selector* that is precisely the
 * silently-drove-somebody-else's-app class the target machinery exists to end,
 * reintroduced one layer below it. So the two spellings are resolved here, once,
 * for every flag rather than for the ones somebody remembered.
 *
 * `--name=` (an empty value) is a value, not an absence — it comes back as `""`,
 * which is what lets a caller be told they named a flag and gave it nothing
 * instead of silently getting the default.
 */

import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { HOME_DIR } from "@plugins/infra/plugins/paths/plugins/data-root-layout/core";

/**
 * The value the caller gave `--name`, in either spelling, or `undefined`.
 *
 * A trailing `--name` with nothing after it yields `undefined` (there is no
 * value), while `--name=` yields `""` (there is one, and it is empty).
 */
export function harnessArg(name: string): string | undefined {
  const bare = `--${name}`;
  const inline = `${bare}=`;
  const argv = process.argv;
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === undefined) continue;
    if (token === bare) return argv[i + 1];
    if (token.startsWith(inline)) return token.slice(inline.length);
  }
  return undefined;
}

/**
 * Flags a SCRIPT asked for (`arg` / `numArg` / `flag`), as opposed to the ones
 * the harness reads itself (`harnessArg`). A flag the harness shares with the
 * script (`--path`) is honoured once the script reads it, so the teardown check
 * for an ignored `--path` (`target.ts`'s `unconsumedPage`) can tell "the script
 * drives its own page" from "the script took `--path` itself".
 */
const readByScript = new Set<string>();

export function wasReadByScript(name: string): boolean {
  return readByScript.has(name);
}

/**
 * `--out` is every e2e script's output path (a file prefix like
 * `$EQUIN_SCRATCH/run/dark`, or a file): the scripts write `<out>-*.png`,
 * `<out>-metrics.json`, … beside it. The directory it sits in is created the
 * moment the script reads the flag, before any browser launches — a missing
 * one used to surface as ENOENT on the first write, after the whole
 * measurement had run (compare-diff). A leading `~` the shell left unexpanded
 * (`--out=~/x` under zsh, a quoted `"~/x"`) is expanded first, so no literal
 * `./~` directory is made. Only a value the caller gave: a script's own
 * fallback is its business.
 */
const OUT_FLAG = "out";

export function arg(name: string): string | undefined;
export function arg(name: string, fallback: string): string;
export function arg(name: string, fallback?: string): string | undefined {
  readByScript.add(name);
  const given = harnessArg(name);
  if (name !== OUT_FLAG || given === undefined || given === "")
    return given ?? fallback;
  const out =
    given === "~" || given.startsWith("~/")
      ? join(HOME_DIR, given.slice(1))
      : given;
  mkdirSync(dirname(out), { recursive: true });
  return out;
}

/** Numeric flag. A non-numeric value is a caller error, not a silent 0. */
export function numArg(name: string, fallback: number): number {
  const raw = arg(name);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) usage(`--${name} expects a number, got ${raw}`);
  return n;
}

/**
 * Presence-only flag (`--headed`, `--verbose`).
 *
 * True for `--name=anything` too, so that a value-taking flag spelled inline is
 * still PRESENT to the callers that ask presence and value separately to tell
 * "named it and gave nothing" from "did not name it".
 */
export function flag(name: string): boolean {
  readByScript.add(name);
  const bare = `--${name}`;
  const inline = `${bare}=`;
  return process.argv.some((t) => t === bare || t.startsWith(inline));
}

/** Print a usage line and exit non-zero. Never returns. */
export function usage(line: string): never {
  console.error(line);
  process.exit(2);
}

/** A flag with no sensible default — absent means the caller misinvoked us. */
export function requireArg(name: string, usageLine: string): string {
  const value = arg(name);
  if (value === undefined || value === "") usage(usageLine);
  return value;
}

/**
 * How the run's Chromium shows itself — never a window on the user's screen
 * unless a person at a terminal asked for one:
 *
 * - `headless-shell` (default): the recorded `chrome-headless-shell`, drawing
 *   on the machine's GPU (WebGL on ANGLE Metal and a WebGPU adapter, on macOS:
 *   `launchChromium`). GPU timings from it are real.
 * - `chrome` (`--headed`): the real Chrome binary of the same revision in
 *   Chrome's own headless mode (`--headless=new`) — extensions load, the GPU
 *   draws, and nothing is drawn on screen. What an extension probe wants from
 *   "headed"; a perf run does not need it.
 * - `window` (`--watch`): the real Chrome in a visible window, for a person
 *   watching the run. Refused when stdin is not a terminal: an agent's shell
 *   has none, and its visible windows landed on the user's desktop while they
 *   worked (task-1796146195-z2eg2k: a perf agent ran a `--headed` script 23
 *   times). No flaw: whether a person is watching cannot be derived from the
 *   API; the terminal is the one honest sign of one.
 */
export type BrowserDisplay = "headless-shell" | "chrome" | "window";

export function browserDisplay(): BrowserDisplay {
  if (flag("watch")) {
    if (process.stdin.isTTY !== true)
      usage(
        "--watch opens a visible Chrome window on the user's screen, so it needs a person at a terminal (stdin is not one). " +
          "Every run already draws on the GPU without a window; for the real Chrome binary (extensions), pass --headed.",
      );
    return "window";
  }
  return flag("headed") ? "chrome" : "headless-shell";
}

/** The `launchChromium` / `launchPersistentChromium` options for a display. */
export function displayLaunchOptions(display: BrowserDisplay): {
  headless: boolean;
  args: string[];
  audio: "none" | "speakers";
} {
  switch (display) {
    case "headless-shell":
      return { headless: true, args: [], audio: "none" };
    case "chrome":
      // Playwright passes no --headless for `headless: false`; this one makes
      // the headed binary run windowless.
      return { headless: false, args: ["--headless=new"], audio: "none" };
    case "window":
      // A person at a terminal watches (and listens to) the run.
      return { headless: false, args: [], audio: "speakers" };
  }
}
