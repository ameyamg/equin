import type { FileFold } from "@plugins/plugin-meta/plugins/plugin-records/core";
import { outsideRingsInCss } from "@plugins/primitives/plugins/css/plugins/ui-kit/core";

// ui-kit:no-outside-ring-css's per-file work as a fold kept along the
// directory tree (`defineFoldCheck`): each stylesheet judged on its own bytes,
// so a pass after an edit reads only the edited files. Its records are keyed
// by this module's closure (the classifier included), so an edit to the
// classifier re-folds every file.

/** One finding of an outside-ring check: where, and what. */
export interface OutsideRingSite {
  path: string;
  line: number;
  text: string;
}

const lineAt = (raw: string, index: number): number =>
  raw.slice(0, index).split("\n").length;

/** Every outside ring a stylesheet draws. */
export const outsideRingCssFold: FileFold<null, OutsideRingSite[]> = {
  url: import.meta.url,
  scan(raw, rel) {
    if (!/box-shadow|outline|@apply/.test(raw)) return [];
    return outsideRingsInCss(raw).map((r) => ({
      path: rel,
      line: lineAt(raw, r.index),
      text: r.text,
    }));
  },
  combine: (parts) => parts.flat(),
};
