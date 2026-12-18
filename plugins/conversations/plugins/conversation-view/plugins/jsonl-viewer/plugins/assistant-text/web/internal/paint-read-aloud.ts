import { heardCount, keyOfWord, sentenceOfWord } from "./heard-words";

/**
 * Paints the words of a reply not read aloud yet fainter, with the CSS
 * Custom Highlight API: the prose is a markdown tree React re-renders as it
 * streams, and a Highlight paints a range over it without touching the DOM
 * React reconciles (the same reason the steady reveal's tail is one).
 */

/** The `::highlight()` the rule in read-aloud.css paints. */
const HIGHLIGHT = "read-aloud-ahead";

/** The attribute on the element painted in: the rule applies under it only. */
export const READ_ALOUD_ATTR = "data-read-aloud";

const painted = new Map<symbol, Range>();

function sync(): void {
  // Newer than the browser floor (Safari 17.2 / Firefox 140): without the
  // API the reply is simply drawn whole, as when nothing reads it aloud.
  if (
    typeof CSS === "undefined" ||
    !("highlights" in CSS) ||
    typeof Highlight === "undefined"
  )
    return;
  if (painted.size === 0) CSS.highlights.delete(HIGHLIGHT);
  else CSS.highlights.set(HIGHLIGHT, new Highlight(...painted.values()));
}

/**
 * Text the voice never says: code blocks, tables, the row's own controls and
 * the "heard to here" mark.
 */
const UNSPOKEN =
  "pre, table, button, [aria-hidden='true'], [data-read-aloud-cut]";

const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu;

interface Located {
  key: string;
  node: Text;
  start: number;
  end: number;
}

/** The words the voice could say in `container`, in document order. */
function drawnWords(container: HTMLElement): {
  words: Located[];
  last: Text | null;
} {
  const words: Located[] = [];
  let last: Text | null = null;
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) =>
      n.parentElement?.closest(UNSPOKEN)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const node = n as Text;
    last = node;
    for (const m of node.data.matchAll(WORD)) {
      words.push({
        key: keyOfWord(m[0]),
        node,
        start: m.index,
        end: m.index + m[0].length,
      });
    }
  }
  return { words, last };
}

/**
 * The sentence of `sentences` (as the voice says them) a caret at
 * `(node, offset)` inside `container` falls in: the word it is in, or the
 * next word after it, mapped by `sentenceOfWord`. `null` when no word the
 * voice says follows it.
 */
export function sentenceAtCaret(
  container: HTMLElement,
  caret: { node: Node; offset: number },
  sentences: readonly string[],
): number | null {
  const { words } = drawnWords(container);
  const at = document.createRange();
  at.setStart(caret.node, caret.offset);
  // The first word whose end is past the caret: the one clicked, or the next.
  const index = words.findIndex((w) => at.comparePoint(w.node, w.end) > 0);
  if (index < 0) return null;
  return sentenceOfWord(words, sentences, index);
}

/**
 * Paint `container`'s words after the `heard` ones faint (`heard` matched
 * word by word: `heardCount`). Everything heard: nothing painted.
 */
export function paintReadAloud(
  key: symbol,
  container: HTMLElement,
  heard: readonly string[],
): void {
  const { words, last } = drawnWords(container);
  const count = heardCount(words, heard);
  const from = words[count];
  if (!from || !last) {
    clearReadAloud(key);
    return;
  }
  const range = document.createRange();
  range.setStart(from.node, from.start);
  range.setEnd(last, last.data.length);
  painted.set(key, range);
  sync();
}

export function clearReadAloud(key: symbol): void {
  if (!painted.delete(key)) return;
  sync();
}
