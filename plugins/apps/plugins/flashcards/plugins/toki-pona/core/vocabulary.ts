import { PROPER_NAME_RE } from "./sitelen-pona";

/** The words of a Toki Pona text, its punctuation dropped: `jan Lisa o, kama!` → jan, Lisa, o, kama. */
export function wordsOfText(toki: string): string[] {
  return toki
    .replace(/[.!?:,]/g, " ")
    .split(" ")
    .filter((w) => w.length > 0);
}

/** A word card: a text of one lowercase word (`moku`), not a phrase or a sentence. */
export function isWordCard(toki: string): boolean {
  return /^[a-z]+$/.test(toki.replace(/[.!?:]$/, ""));
}

/**
 * What a generated sentence may be built from: the deck's word cards, and the
 * proper names its cards already use (`Lisa` in `jan Lisa o, kama!` — a
 * name is no word card, so only the deck's own names pass).
 */
export interface Vocabulary {
  readonly words: ReadonlySet<string>;
  readonly names: ReadonlySet<string>;
}

/** The vocabulary of a deck's texts. */
export function vocabularyOf(texts: readonly string[]): Vocabulary {
  const words = new Set<string>();
  const names = new Set<string>();
  for (const t of texts) {
    if (isWordCard(t)) words.add(t.replace(/[.!?:]$/, ""));
    for (const w of wordsOfText(t)) if (PROPER_NAME_RE.test(w)) names.add(w);
  }
  return { words, names };
}

/** The words of `toki` its vocabulary does not hold, each once, in order. */
export function unknownWords(toki: string, vocabulary: Vocabulary): string[] {
  const out: string[] = [];
  for (const w of wordsOfText(toki)) {
    const known = PROPER_NAME_RE.test(w)
      ? vocabulary.names.has(w)
      : vocabulary.words.has(w);
    if (!known && !out.includes(w)) out.push(w);
  }
  return out;
}
