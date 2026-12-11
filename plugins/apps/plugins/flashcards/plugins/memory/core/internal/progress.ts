import type {
  CardId,
  NodeId,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";

export interface Tally {
  /** Cards known in the deck's current direction (step ≥ 1). */
  readonly known: number;
  readonly total: number;
}

/**
 * Each section's bar: of the distinct cards in it and under it, how many are
 * known in the deck's current direction. Also the deck's own (every card).
 */
export function sectionProgress(
  nodes: readonly { readonly id: NodeId; readonly parentId: NodeId | null }[],
  placements: readonly { readonly cardId: CardId; readonly nodeId: NodeId }[],
  known: ReadonlySet<CardId>,
): { sections: Map<NodeId, Tally>; deck: Tally } {
  const children = new Map<NodeId | null, NodeId[]>();
  for (const n of nodes) {
    const list = children.get(n.parentId) ?? [];
    list.push(n.id);
    children.set(n.parentId, list);
  }
  const own = new Map<NodeId, CardId[]>();
  for (const p of placements) {
    const list = own.get(p.nodeId) ?? [];
    list.push(p.cardId);
    own.set(p.nodeId, list);
  }
  const sections = new Map<NodeId, Tally>();
  const under = (id: NodeId): Set<CardId> => {
    const set = new Set(own.get(id) ?? []);
    for (const c of children.get(id) ?? [])
      for (const x of under(c)) set.add(x);
    let k = 0;
    for (const x of set) if (known.has(x)) k++;
    sections.set(id, { known: k, total: set.size });
    return set;
  };
  const all = new Set<CardId>();
  for (const root of children.get(null) ?? [])
    for (const x of under(root)) all.add(x);
  let k = 0;
  for (const x of all) if (known.has(x)) k++;
  return { sections, deck: { known: k, total: all.size } };
}
