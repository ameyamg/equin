import { walk } from "./scan";

// Bare URLs in an HTML document's text made into links, as a mail client
// does when it shows a message: a sender's HTML often writes a URL as plain
// text (Outlook's Teams invite: "Use the link below to join" over a bare
// https://teams.microsoft.com/… in a <div>), which a browser draws as text
// nobody can click.
//
// The edit splices the source by index, like every edit of this module: only
// the matched text is wrapped, every other byte comes back as written. The
// match is read off the RAW text (entities not decoded), so the href is the
// same bytes the text was — a `&amp;` in it means `&` in an attribute as it
// did in the text — and never holds a `"`, `<` or `>`.

/** Elements whose text is never linked: already a link, not drawn as text, or a control. */
const NO_LINK = new Set([
  "a",
  "button",
  "head",
  "noscript",
  "option",
  "script",
  "select",
  "style",
  "template",
  "textarea",
  "title",
]);

/**
 * A URL as written in text: `http(s)://` or `www.`, not glued to a word,
 * a dot, a slash or an `@` before it (`x.www.y`, an address), up to the first
 * whitespace, quote or angle bracket.
 */
const BARE_URL = /(?<![\w.@/-])(?:https?:\/\/|www\.)[^\s<>"' ]+/gi;

/** A character reference that ends a URL: a space or a character a URL cannot hold. */
const URL_ENDING_REFERENCE =
  /&(?:nbsp|lt|gt|quot|apos|#160|#x0*a0|#34|#39|#60|#62);/i;

/** Punctuation that ends a sentence, not the URL: dropped from its end. */
const TRAILING_PUNCTUATION = /[.,;:!?*]+$/;

const CLOSERS: Readonly<Record<string, string>> = {
  ")": "(",
  "]": "[",
  "}": "{",
};

/** The URL `raw` (a match of {@link BARE_URL}) really is, or null when only a scheme is left. */
function trimUrl(raw: string, form: TextForm): string | null {
  let url = raw;
  if (form === "html") {
    const ending = URL_ENDING_REFERENCE.exec(url);
    if (ending !== null) url = url.slice(0, ending.index);
  }
  // Peel sentence punctuation and closers the URL did not open, in turns:
  // "(see https://x.com/a_(b))." keeps its own `)`, drops the sentence's.
  for (;;) {
    const before = url;
    url = url.replace(TRAILING_PUNCTUATION, "");
    const last = url.at(-1);
    if (last !== undefined && Object.hasOwn(CLOSERS, last)) {
      const open = CLOSERS[last]!;
      const opens = url.split(open).length - 1;
      const closes = url.split(last).length - 1;
      if (closes > opens) url = url.slice(0, -1);
    }
    if (url === before) break;
  }
  return /^(?:https?:\/\/|www\.)[^./]/i.test(url) ? url : null;
}

/**
 * How the searched text is written: `plain` as read, `html` an HTML text run
 * with its character references not decoded (a `&nbsp;` ends a URL).
 */
type TextForm = "plain" | "html";

/** A bare URL found in text: where it is, as written, and where it points. */
export interface BareUrl {
  /** Its first character's index in the searched text. */
  readonly start: number;
  /** The index just past its last character. */
  readonly end: number;
  /** The URL as written (`text.slice(start, end)`). */
  readonly text: string;
  /** Where it points: as written, a `www.` one at `https://`. */
  readonly href: string;
}

function bareUrlsIn(text: string, form: TextForm): BareUrl[] {
  const found: BareUrl[] = [];
  for (const m of text.matchAll(BARE_URL)) {
    const url = trimUrl(m[0], form);
    if (url === null) continue;
    found.push({
      start: m.index,
      end: m.index + url.length,
      text: url,
      href: /^www\./i.test(url) ? `https://${url}` : url,
    });
  }
  return found;
}

/**
 * Every bare URL in plain text (`http(s)://…`, `www.…`), in order, read the
 * same way {@link linkifyBareUrls} reads an HTML body's text: trailing
 * sentence punctuation and a closing bracket the URL did not open are not
 * part of it. For a plain-text body drawn with its URLs as links.
 */
export function findBareUrls(text: string): BareUrl[] {
  return bareUrlsIn(text, "plain");
}

/**
 * `html` with every bare URL in its text (`http(s)://…`, `www.…`) wrapped in
 * `<a href="…">` — a `www.` one pointed at `https://`. Text inside an `<a>`,
 * a control, `<head>`, `<script>`, `<style>`, `<template>`, `<title>` or a
 * comment is left alone. Trailing sentence punctuation and a closing bracket
 * the URL did not open stay outside the link. Every other byte is returned as
 * written; the new links carry nothing but their `href` (a caller rewriting
 * links runs after this).
 */
export function linkifyBareUrls(html: string): string {
  const splices: { start: number; end: number; text: string }[] = [];
  /** Open elements of {@link NO_LINK}, by name. */
  const inside = new Map<string, number>();
  walk(html, {
    onStartTag(tag) {
      if (NO_LINK.has(tag.name)) {
        inside.set(tag.name, (inside.get(tag.name) ?? 0) + 1);
      }
    },
    onEndTag(name) {
      const n = inside.get(name);
      if (n === undefined) return;
      if (n <= 1) inside.delete(name);
      else inside.set(name, n - 1);
    },
    onText(raw, start) {
      if (inside.size > 0) return;
      for (const u of bareUrlsIn(raw, "html")) {
        splices.push({
          start: start + u.start,
          end: start + u.end,
          text: `<a href="${u.href}">${u.text}</a>`,
        });
      }
    },
  });
  splices.sort((a, b) => b.start - a.start);
  let out = html;
  for (const s of splices) {
    out = out.slice(0, s.start) + s.text + out.slice(s.end);
  }
  return out;
}
