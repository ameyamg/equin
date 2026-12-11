import { GRANT_KINDS, type GrantKind } from "./records";

/**
 * The text of `release_main_write` / `release_box_window` /
 * `release_account_write`'s answer, written by the tools and read back by the
 * transcript viewer, from this one place so the two cannot drift. A text the
 * reader does not recognise stays text.
 */
export type ReleaseGrantAnswer =
  /** `grantIds`: the windows (or waiting requests) the call closed. */
  | { kind: "released"; grantKind: GrantKind; grantIds: readonly string[] }
  | { kind: "nothing"; grantKind: GrantKind };

export type ReadReleaseGrantAnswer =
  ReleaseGrantAnswer | { kind: "text"; text: string };

/** Each kind's words: what holds once released, and the empty answer. */
const WORDS: Record<GrantKind, { after: string; nothing: string }> = {
  "main.write": {
    after: "Its token no longer writes to main.",
    nothing: "You hold no window and no waiting request: nothing to hand back.",
  },
  "box.window": {
    after: "The box is told to close it.",
    nothing: "You hold no box window and no waiting request.",
  },
  "account.write": {
    after: "Your worktree only reads the account again.",
    nothing:
      "You hold no account window and no waiting request: nothing to hand back.",
  },
};

/** The answer of the release tool of `grantKind` that closed `grantIds` (none: nothing to hand back). */
export function formatReleaseGrantAnswer(
  grantKind: GrantKind,
  grantIds: readonly string[],
): string {
  const words = WORDS[grantKind];
  return grantIds.length === 0
    ? words.nothing
    : `Handed back: ${grantIds.join(", ")}. ${words.after}`;
}

export function readReleaseGrantAnswer(text: string): ReadReleaseGrantAnswer {
  for (const grantKind of GRANT_KINDS) {
    const words = WORDS[grantKind];
    if (text === words.nothing) return { kind: "nothing", grantKind };
    const prefix = "Handed back: ";
    const suffix = `. ${words.after}`;
    if (text.startsWith(prefix) && text.endsWith(suffix)) {
      const ids = text.slice(prefix.length, -suffix.length).split(", ");
      if (ids.every((id) => /^pgr-\S+$/.test(id)))
        return { kind: "released", grantKind, grantIds: ids };
    }
  }
  return { kind: "text", text };
}
