import { eq } from "drizzle-orm";
import { db } from "@plugins/database/server";
import {
  _flashcardsNodes,
  deckModelOf,
  deriveCards,
  generatorOf,
  readDeckState,
  writeDeck,
  type DeckState,
  type RefusedCard,
} from "@plugins/apps/plugins/flashcards/plugins/decks/server";
import { _flashcardsMemory } from "@plugins/apps/plugins/flashcards/plugins/memory/server";
import type {
  CardId,
  CardJson,
  NodeId,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { GENERATE_COUNT } from "../../core";

/**
 * Why a lesson's generation cannot run (no such lesson any more, a deck no
 * generator here writes for, …): shown on the button as it is, never retried.
 */
export class GenerationRefusedError extends Error {
  override name = "GenerationRefusedError";
}

/** What one generation wrote. */
export interface GenerationOutcome {
  readonly added: number;
  readonly refused: readonly RefusedCard[];
}

/**
 * Write `GENERATE_COUNT` more cards for the lesson `nodeId`: the generator its
 * deck names (`fields.generate.by`, a `FlashcardsServer.Generator`) writes
 * them from the lesson, the cards before it and the ones the user has met;
 * each answer is then checked here as any write is — the deck's fields, not a
 * card the deck already holds
 * (nor twice in the answer), its derived data renders — and the first
 * `GENERATE_COUNT` that pass are added to the lesson as `generated` cards, in
 * one deck write (one history version).
 */
export async function generateForLesson(
  nodeId: NodeId,
): Promise<GenerationOutcome> {
  const deckId = await deckOfNode(nodeId);
  if (deckId === null)
    throw new GenerationRefusedError("This section is gone.");
  const deck = await readDeckState(deckId);
  if (deck === null) throw new GenerationRefusedError("This deck is gone.");
  const node = deck.nodes.get(nodeId);
  if (node === undefined)
    throw new GenerationRefusedError("This section is gone.");
  const by = deck.fields.generate?.by;
  const generator = by === undefined ? null : generatorOf(by);
  if (generator === null)
    throw new GenerationRefusedError(
      by === undefined
        ? "This deck writes no cards of its own."
        : `No generator ${by} here.`,
    );
  const model = deckModelOf(deck.fields);

  const payloadsOf = (ids: Iterable<CardId>) =>
    [...ids].flatMap((id) => {
      const c = deck.cards.get(id);
      return c === undefined ? [] : [c.payload];
    });
  const met = await metCardIds(deck);
  const answer = await generator.generate({
    count: GENERATE_COUNT,
    lesson: { title: node.title, notes: node.notes, example: node.example },
    lessonCards: payloadsOf(cardsIn(deck, [nodeId])),
    earlierCards: payloadsOf(cardsIn(deck, earlierSiblings(deck, nodeId))),
    metCards: payloadsOf(met),
    deckCards: [...deck.cards.values()].map((c) => c.payload),
    source: { deckId, nodeId },
  });

  const refused: RefusedCard[] = [...answer.refused];
  const held = new Set(
    [...deck.cards.values()].map((c) => model.identity(c.payload)),
  );
  const passed: CardJson[] = [];
  for (const raw of answer.payloads) {
    if (passed.length === GENERATE_COUNT) break;
    const text = JSON.stringify(raw);
    const checked = model.checkCard(raw);
    if (!checked.ok) {
      refused.push({ text, reason: checked.problems.join("; ") });
      continue;
    }
    const identity = model.identity(checked.payload);
    if (held.has(identity)) {
      refused.push({ text: identity, reason: "already in the deck" });
      continue;
    }
    held.add(identity);
    passed.push(checked.payload);
  }
  // Derived here first, so one card that cannot be rendered is dropped alone
  // rather than refusing the whole write (the write derives them again).
  const derived = await deriveCards(model, passed);
  const written = passed.filter((p, i) => {
    const r = derived[i]!;
    if (!r.ok)
      refused.push({
        text: model.identity(p),
        reason: r.problems.join("; "),
      });
    return r.ok;
  });
  if (written.length === 0) return { added: 0, refused };

  const outcome = await writeDeck({
    deck: deckId,
    by: `${GENERATE_COUNT} more for “${node.title}”`,
    ops: written.map((payload) => ({
      op: "add_card" as const,
      payload,
      nodes: [nodeId],
      origin: "generated" as const,
    })),
  });
  if (outcome.kind === "refused")
    // Everything was checked above: a refusal now is the deck changing under
    // the call (the lesson deleted, the same card added meanwhile).
    throw new GenerationRefusedError(
      `The deck refused the cards: ${outcome.problems.join("; ")}`,
    );
  return { added: written.length, refused };
}

async function deckOfNode(nodeId: NodeId) {
  const [row] = await db
    .select({ deckId: _flashcardsNodes.deckId })
    .from(_flashcardsNodes)
    .where(eq(_flashcardsNodes.id, nodeId));
  return row?.deckId ?? null;
}

/** The deck's cards the user has answered at least once, in any direction. */
async function metCardIds(deck: DeckState): Promise<Set<CardId>> {
  const rows = await db
    .selectDistinct({ cardId: _flashcardsMemory.cardId })
    .from(_flashcardsMemory)
    .where(eq(_flashcardsMemory.deckId, deck.id));
  return new Set(rows.map((r) => r.cardId));
}

/** The sections ranked before `nodeId` under its parent. */
function earlierSiblings(deck: DeckState, nodeId: NodeId): NodeId[] {
  const node = deck.nodes.get(nodeId)!;
  return [...deck.nodes.values()]
    .filter((n) => n.parentId === node.parentId && n.rank < node.rank)
    .map((n) => n.id);
}

/** The cards in `roots` and every section under them, each once. */
function cardsIn(deck: DeckState, roots: readonly NodeId[]): Set<CardId> {
  const within = new Set<NodeId>(roots);
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of deck.nodes.values())
      if (n.parentId !== null && within.has(n.parentId) && !within.has(n.id)) {
        within.add(n.id);
        grew = true;
      }
  }
  const out = new Set<CardId>();
  for (const p of deck.placements.values())
    if (within.has(p.nodeId)) out.add(p.cardId);
  return out;
}
