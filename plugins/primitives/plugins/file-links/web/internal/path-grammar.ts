/**
 * The one grammar of a path NAMED BY A WHOLE CODE SPAN (`` `~/Movies/a b.mp4` ``):
 * what a rooted path's segments may hold. The file link (`matchCodePath`) and
 * the folder chip (`active-data/folder-link`) both build their pattern from
 * these pieces, so a name the one accepts the other accepts too — they drifted
 * once (spaces accepted for folders only, task-1796827545-cs4hey).
 *
 * A rooted path (`~/…` or `/…`) is how Finder-made names reach an agent's
 * prose, so its segments are words of any character but whitespace, `/` and
 * the characters a file name never holds in practice (`\ : * ? " < > |` and the
 * backtick) — `—`, `(1)`, `'`, `,` and accented letters included — joined by
 * single spaces. A word after a space never starts with `-` or `.`, so a
 * command (`/bin/ls -la /tmp`) stays code. Relative paths never take this form:
 * `cd plugins/apps` is a command, not a path.
 *
 * Syntactic only: `/usr/bin/env python3 run.py` matches. A folder candidate is
 * stat'ed before it is claimed; a file link is not, and opens a missing file.
 */

/** One character of a word: anything but whitespace, `/` and the never-in-a-name set. */
const WORD_CHAR = String.raw`[^\s/\\:*?"<>|\x60]`;
/** The same, minus the dot: a folder leaf, which must not look like a file. */
const WORD_CHAR_NO_DOT = String.raw`[^\s/\\:*?"<>|\x60.]`;
/** What a word after a space may start with: not `-` or `.` (a flag, a relative path). */
const LATER_WORD_START = String.raw`[^\s/\\:*?"<>|\x60.\-]`;

/** A rooted path's directory segment: words joined by single spaces. */
export const ROOTED_SEGMENT = String.raw`${WORD_CHAR}+(?: ${LATER_WORD_START}${WORD_CHAR}*)*`;

/** A rooted path's dotless last segment (a folder's leaf, never a file's). */
export const ROOTED_DOTLESS_LEAF = String.raw`${WORD_CHAR_NO_DOT}+(?: ${LATER_WORD_START}${WORD_CHAR_NO_DOT}*)*`;

/** Files with no extension that still name a file, never a folder. */
export const EXTENSIONLESS_FILES =
  "Makefile|Dockerfile|Gemfile|Rakefile|Procfile|Brewfile";

/**
 * A whole code span that is a rooted file path in the spaced grammar, with an
 * optional `:N` line suffix: group 1 the path, group 2 the line. The last
 * segment holds an extension (`.mp4`) or is an extensionless file name.
 */
export const ROOTED_FILE_PATH_RE = new RegExp(
  String.raw`^(~?\/(?:${ROOTED_SEGMENT}\/)*(?:(?=[^/]*\.[^\s/.]+(?::\d+)?$)${ROOTED_SEGMENT}|${EXTENSIONLESS_FILES}))(?::(\d+))?$`,
  "u",
);
