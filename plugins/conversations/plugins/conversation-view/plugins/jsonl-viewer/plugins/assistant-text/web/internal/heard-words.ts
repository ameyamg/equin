/** A word of the drawn text: where it is, and how it compares. */
export interface DrawnWord {
  /** Lowercased, apostrophes unified: what a heard word is compared with. */
  key: string;
}

const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu;

/** The words of `text`, as keys. */
export function wordKeys(text: string): string[] {
  return [...text.matchAll(WORD)].map((m) => keyOfWord(m[0]));
}

export function keyOfWord(word: string): string {
  return word.toLowerCase().replace(/’/g, "'");
}

/** How far ahead of the last match a heard word is looked for. */
const LOOKAHEAD = 40;

/**
 * How many of the drawn words were heard: the heard words matched in order
 * against the drawn ones, each looked for a little way ahead of the last
 * match — the drawn text holds words the voice skips (code, a table, a URL),
 * and a heard word the drawing lacks (markup the voice kept) is passed over.
 * The answer is the index just past the last drawn word matched.
 */
export function heardCount(
  drawn: readonly DrawnWord[],
  heard: readonly string[],
): number {
  let next = 0;
  for (const word of heard) {
    const end = Math.min(drawn.length, next + LOOKAHEAD);
    for (let k = next; k < end; k++) {
      if (drawn[k]!.key === word) {
        next = k + 1;
        break;
      }
    }
  }
  return next;
}

/**
 * The sentence the drawn word `at` belongs to: the first of `sentences`
 * whose words, matched against the drawn ones as heard words are
 * (`heardCount`), reach past it. `null` when no sentence covers it — a word
 * the voice never says after the last sentence (a trailing code block), or
 * one the voice has not been handed yet.
 */
export function sentenceOfWord(
  drawn: readonly DrawnWord[],
  sentences: readonly string[],
  at: number,
): number | null {
  const heard: string[] = [];
  for (let i = 0; i < sentences.length; i++) {
    heard.push(...wordKeys(sentences[i]!));
    if (heardCount(drawn, heard) > at) return i;
  }
  return null;
}
