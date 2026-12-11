import { db } from "@plugins/database/server";
import { defineHistorySource } from "@plugins/history/plugins/engine/server";
import {
  DECK_HISTORY_SOURCE,
  deckIdKind,
  DeckSnapshotSchema,
  type CardId,
  type CardJson,
  type DeckSnapshot,
} from "../../core";
import { cardKindOf, deriveAll } from "./card-kinds";
import {
  loadDeckState,
  placementKey,
  writeDeckState,
  type DeckState,
} from "./state";

const sameJson = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

function snapshotOf(s: DeckState): DeckSnapshot {
  return {
    name: s.name,
    kind: s.kind,
    nodes: [...s.nodes.values()],
    cards: [...s.cards.values()].map((c) => ({
      id: c.id,
      payload: c.payload,
      origin: c.origin,
    })),
    placements: [...s.placements.values()],
  };
}

/**
 * Every write through `flashcards_write_deck` is a version of its deck
 * (`history/engine`), so an agent's edit can be seen and undone from the
 * deck's history. Never coalesced: each write is an agent's deliberate tool
 * call. A version holds the deck's content — not its study settings, not what
 * a kind derives (the sitelen sitelen SVGs): a restore keeps a card's derived
 * data when its payload is unchanged and derives it again otherwise. Ids are
 * kept, so a card the restore keeps keeps its memory; one it removes takes
 * its memory with it.
 */
export const deckHistorySource = defineHistorySource({
  id: DECK_HISTORY_SOURCE,
  coalesce: false,
  serialize: async (entityId) => {
    const state = await loadDeckState(db, deckIdKind.key(entityId), {
      lock: false,
    });
    if (state === null) return null; // the deck is gone
    return { snapshot: snapshotOf(state), label: state.name };
  },
  restore: async (entityId, raw) => {
    const snap = DeckSnapshotSchema.parse(raw);
    const id = deckIdKind.key(entityId);
    const current = await loadDeckState(db, id, { lock: false });
    if (current === null)
      throw new Error(
        `flashcards: cannot restore ${entityId}, the deck no longer exists`,
      );
    if (snap.kind !== current.kind)
      throw new Error(
        `flashcards: the version is a ${snap.kind} deck, the deck is now ${current.kind}`,
      );
    const kind = cardKindOf(current.kind);
    if (kind === null)
      throw new Error(
        `flashcards: no card kind ${current.kind} here to restore with`,
      );
    // Derive, before the transaction, every card whose payload the restore changes.
    const changed = snap.cards.filter((c) => {
      const now = current.cards.get(c.id);
      return now === undefined || !sameJson(now.payload, c.payload);
    });
    const results = await deriveAll(
      kind,
      changed.map((c) => c.payload),
    );
    const derived = new Map<CardId, CardJson | null>();
    for (const [i, r] of results.entries()) {
      if (!r.ok)
        throw new Error(
          `flashcards: the version's card ${changed[i]!.id} is refused now: ${r.problems.join("; ")}`,
        );
      derived.set(changed[i]!.id, r.derived);
    }
    await db.transaction(async (tx) => {
      const before = await loadDeckState(tx, id, { lock: true });
      if (before === null)
        throw new Error(
          `flashcards: ${entityId} was deleted during the restore`,
        );
      const after: DeckState = {
        id,
        name: snap.name,
        kind: snap.kind,
        nodes: new Map(snap.nodes.map((n) => [n.id, { ...n }])),
        cards: new Map(
          snap.cards.map((c) => {
            const now = before.cards.get(c.id);
            let d: CardJson | null;
            if (now !== undefined && sameJson(now.payload, c.payload))
              d = now.derived;
            else if (derived.has(c.id)) d = derived.get(c.id) ?? null;
            else
              throw new Error(
                `flashcards: card ${c.id} changed during the restore; restore again`,
              );
            return [c.id, { ...c, derived: d }];
          }),
        ),
        placements: new Map(
          snap.placements.map((p) => [
            placementKey(p.cardId, p.nodeId),
            { ...p },
          ]),
        ),
      };
      await writeDeckState(tx, before, after);
    });
  },
});
