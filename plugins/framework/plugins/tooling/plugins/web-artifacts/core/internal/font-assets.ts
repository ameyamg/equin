// Imported fonts are files of the artifact, never base64 in its JS — the
// sibling of `image-assets.ts`, for the same reason: vite's library mode
// inlines every imported asset as a `data:` URL, whatever
// `assetsInlineLimit` says, so a plugin's font would ride inside its
// `index.js`. The file is emitted beside the modules (the store dir is
// content-addressed) and the module evaluates to `framework/font-import`'s
// `ImportedFont`, its URL resolved against the importing chunk's own URL.

import type { Plugin as VitePlugin } from "vite";
import {
  FONT_IMPORT_RE,
  fontModuleCode,
} from "@plugins/framework/plugins/font-import/core";

/**
 * The vite plugin emitting every imported font as a file of the artifact.
 * `readFile` is the builder's own (this module stays free of the filesystem).
 */
export function fontAssetsPlugin(
  readFile: (path: string) => Promise<Uint8Array>,
): VitePlugin {
  return {
    name: "web-artifacts:font-assets",
    enforce: "pre",
    async load(id) {
      if (id.includes("?") || !FONT_IMPORT_RE.test(id)) return null;
      const ref = this.emitFile({
        type: "asset",
        name: id.slice(id.lastIndexOf("/") + 1),
        originalFileName: id,
        source: await readFile(id),
      });
      return {
        code: fontModuleCode(id, `import.meta.ROLLUP_FILE_URL_${ref}`),
        moduleType: "js",
      };
    },
  };
}
