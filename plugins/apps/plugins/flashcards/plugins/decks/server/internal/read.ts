import { count } from "drizzle-orm";
import { db } from "@plugins/database/server";
import {
  type CardId,
  type CardKind,
  type NodeId,
  type ReadDeckAnswer,
  type ReadDeckSection,
} from "../../core";
import { cardKindOf } from "./card-kinds";
import { loadDeckState, type NodeState } from "./state";
import { _flashcardsCards, _flashcardsDecks } from "./tables";
import { findDeck } from "./write";

/** Past this many cards in what a read covers, cards are counted, not listed. */
export const READ_CARDS_MAX = 400;

const byRank = <T extends { rank: string }>(a: T, b: T) =>
  a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0;

/** Every kind's payload, in words. */
export function kindLines(kinds: readonly CardKind[]): string[] {
  return kinds.map(
    (k) =>
      `- \`${k.id}\` (${k.label}) — faces: ${k.faces.map((f) => `\`${f.id}\``).join(", ")}. Payload: ${k.payloadHelp}`,
  );
}

/** `flashcards_read_deck` with no deck: every deck, its kind and size. */
export async function readDeckList(): Promise<ReadDeckAnswer> {
  const decks = await db
    .select({
      id: _flashcardsDecks.id,
      name: _flashcardsDecks.name,
      kind: _flashcardsDecks.kind,
    })
    .from(_flashcardsDecks)
    .orderBy(_flashcardsDecks.name);
  const sizes = new Map(
    (
      await db
        .select({ deckId: _flashcardsCards.deckId, n: count() })
        .from(_flashcardsCards)
        .groupBy(_flashcardsCards.deckId)
    ).map((r) => [r.deckId, r.n]),
  );
  return {
    kind: "decks",
    decks: decks.map((d) => ({
      name: d.name,
      id: d.id,
      kind: d.kind,
      cards: sizes.get(d.id) ?? 0,
    })),
  };
}

/** `flashcards_read_deck({ deck, node? })`: the deck's tree (or one section's) with its cards. */
export async function readDeck(
  deckRef: string,
  nodeRef: string | undefined,
): Promise<ReadDeckAnswer> {
  const found = await findDeck(deckRef);
  if (found === null) return { kind: "no-deck", deck: deckRef };
  const state = await loadDeckState(db, found.id, { lock: false });
  if (state === null) return { kind: "no-deck", deck: deckRef };
  const kind = cardKindOf(state.kind)?.kind ?? null;
  const children = new Map<NodeId | null, NodeState[]>();
  for (const n of state.nodes.values()) {
    const list = children.get(n.parentId) ?? [];
    list.push(n);
    children.set(n.parentId, list);
  }
  for (const list of children.values()) list.sort(byRank);
  const cardsIn = new Map<NodeId, { cardId: CardId; rank: string }[]>();
  const sectionsOf = new Map<CardId, NodeId[]>();
  for (const p of state.placements.values()) {
    const list = cardsIn.get(p.nodeId) ?? [];
    list.push(p);
    cardsIn.set(p.nodeId, list);
    sectionsOf.set(p.cardId, [...(sectionsOf.get(p.cardId) ?? []), p.nodeId]);
  }
  for (const list of cardsIn.values()) list.sort(byRank);

  let roots: NodeState[];
  if (nodeRef === undefined) roots = children.get(null) ?? [];
  else {
    const n =
      state.nodes.get(nodeRef as NodeId) ??
      [...state.nodes.values()].find((x) => x.title === nodeRef);
    if (n === undefined)
      return { kind: "no-section", deck: state.name, section: nodeRef };
    roots = [n];
  }
  const covered = new Set<CardId>();
  const walk = (n: NodeState) => {
    for (const p of cardsIn.get(n.id) ?? []) covered.add(p.cardId);
    for (const c of children.get(n.id) ?? []) walk(c);
  };
  roots.forEach(walk);
  const listCards = covered.size <= READ_CARDS_MAX;

  const summary = (id: CardId) => {
    const c = state.cards.get(id)!;
    return kind === null ? JSON.stringify(c.payload) : kind.summary(c.payload);
  };
  const tree: ReadDeckSection[] = [];
  const render = (n: NodeState, depth: number) => {
    const own = cardsIn.get(n.id) ?? [];
    tree.push({
      depth,
      id: n.id,
      title: n.title,
      cardCount: own.length,
      example: n.example,
      notes: n.notes,
      cards: listCards
        ? own.map((p) => ({
            id: p.cardId,
            summary: summary(p.cardId),
            generated: state.cards.get(p.cardId)!.origin === "generated",
            alsoIn: (sectionsOf.get(p.cardId) ?? [])
              .filter((x) => x !== n.id)
              .map((x) => state.nodes.get(x)?.title ?? x),
          }))
        : [],
    });
    for (const c of children.get(n.id) ?? []) render(c, depth + 1);
  };
  roots.forEach((n) => render(n, 0));
  return {
    kind: "deck",
    name: state.name,
    id: state.id,
    cardKind: state.kind,
    cards: state.cards.size,
    sections: state.nodes.size,
    kindHelp: kind === null ? null : kindLines([kind]).join("\n"),
    countedOnly: listCards ? null : covered.size,
    tree,
  };
}
