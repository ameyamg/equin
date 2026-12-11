/**
 * What a font import evaluates to: `import font from "./x.otf"` is
 * `{ src }`, the URL a plugin's own `@font-face` loads the file from. The
 * ambient `*.otf` / `*.ttf` / `*.woff` / `*.woff2` declarations
 * (`web-core/web/font-imports.d.ts`) type every import as this.
 *
 * Why a module of its own, not vite's default: vite's library mode inlines
 * every imported asset as a `data:` URL, so a 200 KB font would ride inside
 * its plugin's `index.js`, parsed with the code on every route that loads the
 * plugin and never cached apart from it. The web build emits it as a file of
 * the artifact instead (`web-artifacts`' `fileAssetsPlugin`).
 */
export interface ImportedFont {
  /** Where the font is fetched from: a served file, or a `data:` URL off the web build. */
  readonly src: string;
  /** The CSS `format()` hint for `@font-face`'s `src` (`opentype`, `woff2`, …). */
  readonly format: string;
}

/** The font types an import may name, with their MIME type and CSS `format()` hint. */
export const FONT_IMPORT_TYPES: Readonly<
  Record<string, { mime: string; format: string }>
> = {
  otf: { mime: "font/otf", format: "opentype" },
  ttf: { mime: "font/ttf", format: "truetype" },
  woff: { mime: "font/woff", format: "woff" },
  woff2: { mime: "font/woff2", format: "woff2" },
};

/** A module id naming a font file, query-free (`?raw`, `?url`, `?inline` still mean what vite says). */
export const FONT_IMPORT_RE = new RegExp(
  `\\.(${Object.keys(FONT_IMPORT_TYPES).join("|")})$`,
  "i",
);

function typeOf(file: string): { mime: string; format: string } {
  const ext = file.slice(file.lastIndexOf(".") + 1).toLowerCase();
  const type = FONT_IMPORT_TYPES[ext];
  if (type === undefined)
    throw new Error(`[font-import] no font type for ${file}`);
  return type;
}

/** `bytes` as a `data:` URL of the file's font type. */
export function fontDataUrl(file: string, bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:${typeOf(file).mime};base64,${btoa(binary)}`;
}

/**
 * The module a font import loads: its default export the `ImportedFont`,
 * `srcExpression` a JS expression for the URL (a string literal, or a
 * bundler's file-URL placeholder).
 */
export function fontModuleCode(file: string, srcExpression: string): string {
  return (
    `export default Object.freeze({ src: ${srcExpression}, ` +
    `format: ${JSON.stringify(typeOf(file).format)} });\n`
  );
}
