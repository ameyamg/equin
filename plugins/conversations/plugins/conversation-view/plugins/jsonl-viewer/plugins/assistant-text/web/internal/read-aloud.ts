import { useCallback, useSyncExternalStore } from "react";

/**
 * How far a voice has read one text block of an agent's reply aloud — what a
 * reader (voice mode) publishes, and what the reply's prose draws: the words
 * not said yet faint, the rest bright; or, for a block whose rest will never
 * be said, a "Not read aloud" note under it.
 */
export interface ReadAloudMark {
  /**
   * The block's markdown as the reader had it — the streamed text, so a
   * prefix of the finished row's text (or the row's text a prefix of it,
   * while the stand-in is behind). Which row the mark is for is decided by
   * this, since a message's text blocks share its id.
   */
  text: string;
  /**
   * The words said of it so far, as the voice said them (markup left out,
   * code and tables skipped): `""` before its first word.
   */
  heard: string;
  /**
   * `reading`: being read — the words after `heard` are drawn faint.
   * `unread`: its rest will not be said (the stream was cut, the voice could
   * not keep it) — drawn whole, with a note saying so.
   */
  state: "reading" | "unread";
}

const marks = new Map<string, readonly ReadAloudMark[]>();
const listeners = new Set<() => void>();

const keyOf = (conversationId: string, messageId: string) =>
  `${conversationId}\u0000${messageId}`;

/**
 * Publish how far message `messageId` of conversation `conversationId` was
 * read aloud, one mark per text block; `null` (or no marks) draws it as
 * usual. Page state: nothing is stored.
 */
export function setReadAloud(
  conversationId: string,
  messageId: string,
  next: readonly ReadAloudMark[] | null,
): void {
  const key = keyOf(conversationId, messageId);
  if (next === null || next.length === 0) {
    if (!marks.delete(key)) return;
  } else {
    marks.set(key, next);
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const NONE: readonly ReadAloudMark[] = [];

/** The mark for the block whose text is `text`, if a reader published one. */
export function useReadAloudMark(
  conversationId: string,
  messageId: string | null,
  text: string,
): ReadAloudMark | null {
  const read = useCallback(
    () =>
      messageId === null
        ? NONE
        : (marks.get(keyOf(conversationId, messageId)) ?? NONE),
    [conversationId, messageId],
  );
  const all = useSyncExternalStore(subscribe, read, read);
  return markFor(all, text);
}

/** The mark of `all` whose block is the row drawing `text`. */
export function markFor(
  all: readonly ReadAloudMark[],
  text: string,
): ReadAloudMark | null {
  const row = text.trim();
  if (row === "") return null;
  return (
    all.find((m) => {
      const block = m.text.trim();
      return block !== "" && (block.startsWith(row) || row.startsWith(block));
    }) ?? null
  );
}
