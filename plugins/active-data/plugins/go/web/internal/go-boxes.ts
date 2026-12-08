import { useSyncExternalStore } from "react";
import type { LexicalEditor } from "lexical";

/**
 * Which of an editor's `<go>` regions are drawn as a box, by close marker, and
 * the box's lines (paragraph keys, top to bottom): the region plugin publishes
 * them, a close marker reads whether it draws the box's ✕ (the rail running
 * down the whole box) or an inline cap. Only WHICH lines — never where: the box
 * is drawn by the lines themselves (`go-region-plugin.tsx`).
 */
export type BoxLines = readonly string[];

interface BoxStore {
  boxes: ReadonlyMap<string, BoxLines>;
  listeners: Set<() => void>;
}

const stores = new WeakMap<LexicalEditor, BoxStore>();

function storeOf(editor: LexicalEditor): BoxStore {
  let store = stores.get(editor);
  if (!store) {
    store = { boxes: new Map(), listeners: new Set() };
    stores.set(editor, store);
  }
  return store;
}

const sameLines = (a: BoxLines | undefined, b: BoxLines) =>
  a !== undefined && a.length === b.length && a.every((k, i) => k === b[i]);

/** Publishes the regions drawn as a box: close marker → the box's lines. */
export function setBoxes(
  editor: LexicalEditor,
  boxes: ReadonlyMap<string, BoxLines>,
) {
  const store = storeOf(editor);
  const prev = store.boxes;
  if (
    prev.size === boxes.size &&
    [...boxes].every(([close, lines]) => sameLines(prev.get(close), lines))
  )
    return;
  // Keep the previous array of an unchanged box, so its reader's deps hold.
  store.boxes = new Map(
    [...boxes].map(([close, lines]) => {
      const old = prev.get(close);
      return [close, old && sameLines(old, lines) ? old : lines];
    }),
  );
  for (const listener of store.listeners) listener();
}

/** The lines of the box the region `closeKey` closes, or null when inline. */
export function useBoxLines(
  editor: LexicalEditor,
  closeKey: string,
): BoxLines | null {
  const store = storeOf(editor);
  const read = () => store.boxes.get(closeKey) ?? null;
  return useSyncExternalStore(
    (listener) => {
      store.listeners.add(listener);
      return () => store.listeners.delete(listener);
    },
    read,
    read,
  );
}
