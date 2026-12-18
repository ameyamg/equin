import type { FileFold } from "@plugins/plugin-meta/plugins/plugin-records/core";
import { outsideRingDirectives } from "@plugins/primitives/plugins/css/plugins/ui-kit/core";
import type { OutsideRingSite } from "./no-outside-ring-css.scan";

// ui-kit:no-outside-ring-disable's per-file work as a fold kept along the
// directory tree (`defineFoldCheck`): each source judged on its own bytes.

/** Every ESLint comment in a source file that can switch `ui-kit/no-outside-ring` off. */
export const outsideRingDisableFold: FileFold<null, OutsideRingSite[]> = {
  url: import.meta.url,
  scan(raw, rel) {
    if (!raw.includes("no-outside-ring") && !raw.includes("eslint-disable"))
      return [];
    return outsideRingDirectives(raw).map((index) => ({
      path: rel,
      line: raw.slice(0, index).split("\n").length,
      text: raw.slice(index).split("\n")[0]!.trim(),
    }));
  },
  combine: (parts) => parts.flat(),
};
