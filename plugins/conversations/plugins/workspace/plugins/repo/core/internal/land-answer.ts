import {
  readRunStillRunning,
  type RunStillRunning,
} from "@plugins/infra/plugins/mcp/core";

/**
 * The text of `land`'s answer, written by its tool and read back by the
 * transcript viewer, from this one place so the two cannot drift. A text the
 * reader does not recognise stays text. "Still running" is every run tool's
 * answer (`infra/mcp`'s `readRunStillRunning`).
 */
export type LandAnswer =
  /** Main moved to the landed commit. */
  | { kind: "landed"; projectName: string; sha: string; subject: string }
  /** Nothing landed; `message` says why. */
  | { kind: "refused"; message: string }
  /** The land's run died before writing its outcome; main may have moved. */
  | { kind: "crashed"; landId: string; why: string };

export type ReadLandAnswer =
  LandAnswer | RunStillRunning | { kind: "text"; text: string };

/** How a refusal for a failed check begins; the rest is the check run's own
 *  answer (project-runs' `readProjectCommandAnswer` reads it). */
export const LAND_CHECK_FAILED = "The check failed: ";

export function formatLandAnswer(answer: LandAnswer): string {
  switch (answer.kind) {
    case "landed":
      return `Landed: ${answer.projectName}'s main is now ${answer.sha} ("${answer.subject}"), and your task reads done. Write a short summary of what you landed, then end your turn (or call exit_clean when you are finished).`;
    case "refused":
      return `Refused: ${answer.message}`;
    case "crashed":
      return `The land ${answer.landId} stopped before it said what it did (${answer.why}). Main may or may not have moved: look at the repository's main (\`git log main\`) — if your commit is not on it, land again.`;
  }
}

const LANDED =
  /^Landed: (.+)'s main is now ([0-9a-f]+) \("([\s\S]*)"\), and your task reads done\./;
const CRASHED =
  /^The land (\S+) stopped before it said what it did \(([\s\S]*)\)\. Main may or may not have moved/;

export function readLandAnswer(text: string): ReadLandAnswer {
  const still = readRunStillRunning(text);
  if (still !== null) return still;
  if (text.startsWith("Refused: "))
    return { kind: "refused", message: text.slice("Refused: ".length) };
  const landed = LANDED.exec(text);
  if (landed)
    return {
      kind: "landed",
      projectName: landed[1]!,
      sha: landed[2]!,
      subject: landed[3]!,
    };
  const crashed = CRASHED.exec(text);
  if (crashed)
    return { kind: "crashed", landId: crashed[1]!, why: crashed[2]! };
  return { kind: "text", text };
}
