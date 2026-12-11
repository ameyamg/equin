import type { CardId } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { useLive } from "@plugins/network/plugins/live/web";
import { flashcardsAskMessages } from "../../core";

type Ready<R> = Extract<R, { status: "ready" }>;
export type AskMessageRow = Ready<
  ReturnType<typeof useCardMessages>
>["data"][number];

/** Every message of one card's threads, live, in order. */
export function useCardMessages(cardId: CardId) {
  return useLive(flashcardsAskMessages, { where: { cardId } });
}

/** The card's turn a thread belongs to: a round and the answer seq it was asked at. */
export interface Turn {
  readonly roundId: string;
  readonly seq: number;
}

/** One thread of a card: its turn's messages, in order. */
export interface AskThreadRows {
  readonly key: string;
  readonly messages: readonly AskMessageRow[];
}

/**
 * A card's messages split into the thread of the turn on screen and the
 * earlier ones, newest first (the prototype's `.past` rows).
 */
export function splitThreads(
  rows: readonly AskMessageRow[],
  turn: Turn,
): { current: readonly AskMessageRow[]; past: readonly AskThreadRows[] } {
  const byKey = new Map<string, AskMessageRow[]>();
  for (const r of rows) {
    const key = `${r.roundId}:${r.turn}`;
    const list = byKey.get(key) ?? [];
    list.push(r);
    byKey.set(key, list);
  }
  const currentKey = `${turn.roundId}:${turn.seq}`;
  const past: AskThreadRows[] = [];
  for (const [key, messages] of byKey)
    if (key !== currentKey)
      past.push({ key, messages: [...messages].sort((a, b) => a.pos - b.pos) });
  past.reverse();
  return {
    current: [...(byKey.get(currentKey) ?? [])].sort((a, b) => a.pos - b.pos),
    past,
  };
}
