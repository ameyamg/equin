import { decodeHtmlText } from "./decode";
import {
  scannedElementOf,
  walk,
  type RawStartTag,
  type ScannedElement,
} from "./scan";

// Where a document's trailing element begins: the outermost element `match`
// picks after which nothing visible follows — only whitespace, line breaks
// and the closing tags of its ancestors. A mail reader folds a reply's quoted
// history by it (`gmail_quote`, `<blockquote>`), as Gmail does.

/** Elements that draw something with no text of their own. */
const VISIBLE_EMPTY = new Set([
  "img",
  "hr",
  "video",
  "audio",
  "iframe",
  "object",
  "embed",
  "svg",
  "canvas",
  "input",
  "button",
  "select",
  "textarea",
]);

/** Elements whose content is never drawn. */
const UNDRAWN = new Set(["head", "style", "script", "template", "title"]);

/** Whitespace a browser draws as nothing visible, `&nbsp;` included. */
const BLANK = /^[\s ]*$/;

/**
 * The index of the `<` of the first outermost element `match` picks with
 * nothing visible after it (see the file comment), or null when none does.
 * Elements inside a picked one are not offered to `match`.
 */
export function trailingElementStart(
  html: string,
  match: (el: ScannedElement) => boolean,
): number | null {
  const open: { name: string; picked: boolean; undrawn: boolean }[] = [];
  let start: number | null = null;
  const inside = () => open.some((e) => e.picked || e.undrawn);
  walk(html, {
    onStartTag(tag: RawStartTag) {
      const quiet = inside();
      const picked = !quiet && match(scannedElementOf(tag));
      if (picked) start ??= tag.start;
      else if (!quiet && VISIBLE_EMPTY.has(tag.name)) start = null;
      open.push({ name: tag.name, picked, undrawn: UNDRAWN.has(tag.name) });
    },
    onText(raw) {
      if (!inside() && !BLANK.test(decodeHtmlText(raw))) start = null;
    },
    onEndTag(name) {
      const at = open.findLastIndex((e) => e.name === name);
      if (at >= 0) open.length = at;
    },
  });
  return start;
}
