import {
  EXTENSIONLESS_FILES,
  ROOTED_DOTLESS_LEAF,
  ROOTED_SEGMENT,
} from "@plugins/primitives/plugins/file-links/web";

/**
 * The SYNTACTIC gate for a backticked folder path: `~/Downloads/showcase/`,
 * `/tmp/out`, `plugins/apps/`.
 *
 * Shapes: rooted (`~/…` or `/…`, any depth) or relative with at least one
 * `/`. Segments are word characters plus `.@+-`, a leading dot allowed
 * (`~/.config/`); `..` and `./` are not paths an agent hands a reader.
 *
 * A rooted path's segments follow the shared spaced grammar of
 * `primitives/file-links` (`ROOTED_SEGMENT` / `ROOTED_DOTLESS_LEAF`): words of
 * any name character — `—`, `(1)`, accents — joined by single spaces
 * (`~/Documents/Justificatif de domicile/`, Finder names folders that way), a
 * word after a space never starting with `-` or `.`, so a command
 * (`/bin/ls -la /tmp`) stays out. One grammar for the file link and this chip,
 * so a name the one accepts the other does too.
 * A relative path may not hold a space: `cd plugins/apps` is a command, not a
 * folder of the checkout, and would cost a stat for every one written.
 *
 * It must never full-match what `primitives/file-links`' `matchCodePath`
 * links as a FILE: the arbitration chain runs before the file-path inline
 * code handler, and a candidate that matches and then declines renders the
 * plain terminal — the file link would be lost. A file path's last segment
 * holds a dot or is a well-known extensionless name, so a folder path here
 * either ends in `/` or ends in a dotless segment that is not one of those
 * names. The overlap with the file-path test is pinned in `pattern.test.ts`.
 *
 * Syntactic only — `a/b` ("and/or") matches; the claim's stat says whether
 * the folder is real.
 */
const SEG = String.raw`\.?[\w@+-][\w.@+-]*`;
const LEAF = String.raw`[\w@+-]+`;

export const FOLDER_PATH_RE = new RegExp(
  String.raw`^(?!(?:.*\/)?(?:${EXTENSIONLESS_FILES})$)(?=.*\w)(?:~?\/(?:${ROOTED_SEGMENT}\/)*(?:${ROOTED_DOTLESS_LEAF})?|(?:${SEG}\/)+(?:${LEAF})?)$`,
  "u",
);
