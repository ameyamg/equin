import {
  htmlVisibleText,
  scanHtml,
  trailingElementStart,
  type ScannedElement,
} from "@plugins/infra/plugins/html-decode/core";

// What a body ends with that the reader folds behind "…", as Gmail does: a
// reply's quoted history. And whether an HTML body paints its own colours,
// which decides the page it is drawn on.

/** Whether the element is a reply's quote: Gmail's (and Mail's own) `gmail_quote`, Yahoo's, or a `<blockquote>` (Apple Mail, Outlook on the web, Thunderbird). */
function isQuote(el: ScannedElement): boolean {
  if (el.name === "blockquote") return true;
  const cls = ` ${el.attr("class") ?? ""} `;
  return / (gmail_quote|gmail_quote_container|yahoo_quoted) /.test(cls);
}

/**
 * Where the quoted history an HTML body ends with begins (an index into
 * `html`), or null: none, or nothing but history (a message is never folded
 * away whole). A `gmail_quote` holding no `<blockquote>` is a forwarded
 * message, which is what the mail says: kept.
 */
export function htmlHistoryAt(html: string): number | null {
  const at = trailingElementStart(html, isQuote);
  if (at === null) return null;
  if (!/<blockquote\b/i.test(html.slice(at))) return null;
  return htmlVisibleText(html.slice(0, at)).length > 0 ? at : null;
}

/** A line that introduces a quote: "On …, … wrote:" (Gmail, Apple Mail, Mail's own) or its French form. */
const ATTRIBUTION = /^(On .{4,300} wrote|Le .{4,300} a écrit\s?)\s*:\s*$/;

/**
 * Where the quoted history a plain-text body ends with begins (an index into
 * `text`): its trailing `>` lines, with the attribution line and blank lines
 * just above them. Null: none, or nothing but history.
 */
export function textHistoryAt(text: string): number | null {
  const lines = text.split("\n");
  const starts: number[] = [];
  let at = 0;
  for (const l of lines) {
    starts.push(at);
    at += l.length + 1;
  }
  let i = lines.length;
  while (i > 0 && lines[i - 1]!.trim() === "") i--;
  const end = i;
  while (i > 0 && lines[i - 1]!.trimStart().startsWith(">")) i--;
  if (i === end) return null;
  while (i > 0 && lines[i - 1]!.trim() === "") i--;
  if (i > 0 && ATTRIBUTION.test(lines[i - 1]!.trim())) i--;
  while (i > 0 && lines[i - 1]!.trim() === "") i--;
  if (i === 0) return null;
  return starts[i]!;
}

/** A declaration that paints: a colour or a background. */
const PAINT = /(^|;)\s*(color|background(-color|-image)?)\s*:/i;
/** Attributes that paint (old table and font markup). */
const PAINT_ATTRS = ["bgcolor", "color", "text", "link", "vlink", "alink"];

/**
 * Whether an HTML body paints colours of its own — a `<style>` sheet, a
 * colour or background attribute, or an inline colour or background. One
 * that does was written for a page of its own colours (a white one); one
 * that does not (a message typed in a mail client) reads in any.
 */
export function paintsOwnColours(html: string): boolean {
  let paints = false;
  scanHtml(html, {
    anyElement(el) {
      if (paints) return;
      if (el.name === "style") paints = true;
      else if (PAINT_ATTRS.some((a) => el.attr(a) !== undefined)) paints = true;
      else if (el.attr("background") !== undefined) paints = true;
      else if (PAINT.test(el.attr("style") ?? "")) paints = true;
    },
  });
  return paints;
}
