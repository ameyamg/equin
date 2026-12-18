import { createSha256 } from "@plugins/packages/plugins/string-hash/core";

/**
 * What the build writes where the extension's build goes, before it is known:
 * the scripts' `__EXTENSION_BUILD__` (a Bun `define`) and the manifest's
 * `version_name`.
 */
export const EXTENSION_BUILD_PLACEHOLDER = "@@EXTENSION_BUILD@@";

/** What the build writes where the whole shell's digest goes: the popup's
 *  `__SHELL_DIGEST__` — and nowhere else ({@link stampShell} refuses it). */
export const SHELL_DIGEST_PLACEHOLDER = "@@SHELL_DIGEST@@";

/**
 * The popup's own files. Chrome reads them from disk on each open, and
 * nothing keeps them running across opens, so changing them takes no
 * extension reload. Every other part does: the manifest and the service
 * worker are read only when the extension (re)loads, and the offscreen
 * document, the content script and the permissions page stay open across a
 * build (a recording's recorder, a tab's injected script).
 */
export const POPUP_FILES: ReadonlySet<string> = new Set([
  "popup.html",
  "popup.js",
]);

/** Files the stamps are written into (the rest — icons — are bytes). */
const TEXT_FILE = /\.(js|json|html)$/;

/**
 * Stamp the shell with its two builds, each a digest taken with the
 * placeholders still in place, then written over them in every text file:
 *
 * - `extensionBuild`: every file but the popup's ({@link POPUP_FILES}) — the
 *   manifest's `version_name` and every script's `EXTENSION_BUILD`. A change
 *   to any of them is a new manifest, so the popup reloads the extension; a
 *   change to the popup alone is not: every other part is byte for byte the
 *   one Chrome runs, so what runs IS the new build.
 * - `digest`: every file — the build as a whole (`shell-digest.txt`, the
 *   popup's `SHELL_DIGEST`, what Settings compares).
 */
export function stampShell(files: ReadonlyMap<string, Buffer>): {
  digest: string;
  extensionBuild: string;
  files: Map<string, Buffer>;
} {
  const manifest = files.get("manifest.json");
  if (
    manifest === undefined ||
    (JSON.parse(manifest.toString()) as { version_name?: unknown })
      .version_name !== EXTENSION_BUILD_PLACEHOLDER
  )
    throw new Error(
      `the shell's manifest.json must carry version_name ${EXTENSION_BUILD_PLACEHOLDER}`,
    );
  // No flaw: the whole shell's digest changes with the popup, so a part
  // outside it carrying the digest would change with the popup too — and
  // reload the extension for it. A bundler pulls a module in wherever it is
  // imported; only the bundle says where it went.
  for (const [name, bytes] of files)
    if (!POPUP_FILES.has(name) && bytes.includes(SHELL_DIGEST_PLACEHOLDER))
      throw new Error(
        `${name} carries the whole shell's digest (shell-digest.ts): only the popup may, or a popup-only change reloads the extension`,
      );
  const sorted = [...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const digestOf = (entries: [string, Buffer][]): string => {
    const hasher = createSha256();
    for (const [name, bytes] of entries) hasher.update(name).update(bytes);
    return hasher.hex();
  };
  const digest = digestOf(sorted);
  const extensionBuild = digestOf(
    sorted.filter(([name]) => !POPUP_FILES.has(name)),
  );
  const stamped = new Map<string, Buffer>();
  for (const [name, bytes] of files)
    stamped.set(
      name,
      TEXT_FILE.test(name)
        ? Buffer.from(
            bytes
              .toString()
              .replaceAll(EXTENSION_BUILD_PLACEHOLDER, extensionBuild)
              .replaceAll(SHELL_DIGEST_PLACEHOLDER, digest),
          )
        : bytes,
    );
  return { digest, extensionBuild, files: stamped };
}
