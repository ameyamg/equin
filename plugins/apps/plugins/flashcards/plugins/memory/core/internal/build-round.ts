import type {
  CardId,
  NodeId,
  RoundMode,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { mulberry32 } from "@plugins/packages/plugins/seeded-random/core";
import type { RoundId } from "./id-kinds";
import { isReady, type Memory } from "./scheduler";

interface TreeNode {
  readonly id: NodeId;
  readonly parentId: NodeId | null;
  readonly rank: string;
}
interface Placement {
  readonly cardId: CardId;
  readonly nodeId: NodeId;
  readonly rank: string;
}

const byRank = <T extends { rank: string }>(a: T, b: T) =>
  a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0;

/**
 * The cards of the picked sections, in deck order: the tree walked depth
 * first in rank order, each section's own cards (in their rank) before its
 * sub-sections'. A section counts when it or a section above it is picked.
 * A card in several sections is listed once, where it first appears.
 */
export function deckOrder(
  nodes: readonly TreeNode[],
  placements: readonly Placement[],
  picked: ReadonlySet<NodeId>,
): CardId[] {
  const children = new Map<NodeId | null, TreeNode[]>();
  for (const n of nodes) {
    const list = children.get(n.parentId) ?? [];
    list.push(n);
    children.set(n.parentId, list);
  }
  for (const list of children.values()) list.sort(byRank);
  const cardsIn = new Map<NodeId, Placement[]>();
  for (const p of placements) {
    const list = cardsIn.get(p.nodeId) ?? [];
    list.push(p);
    cardsIn.set(p.nodeId, list);
  }
  for (const list of cardsIn.values()) list.sort(byRank);
  const out: CardId[] = [];
  const seen = new Set<CardId>();
  const walk = (parent: NodeId | null, inPicked: boolean) => {
    for (const n of children.get(parent) ?? []) {
      const on = inPicked || picked.has(n.id);
      if (on)
        for (const p of cardsIn.get(n.id) ?? [])
          if (!seen.has(p.cardId)) {
            seen.add(p.cardId);
            out.push(p.cardId);
          }
      walk(n.id, on);
    }
  };
  walk(null, false);
  return out;
}

export interface BuildRoundInput {
  readonly mode: RoundMode;
  /** How many cards the round asks at most. */
  readonly size: number;
  /** The picked sections' cards, in deck order (`deckOrder`). */
  readonly cards: readonly CardId[];
  /** What is known of those cards in the deck's current direction; a card absent here was never answered in it. */
  readonly memory: ReadonlyMap<CardId, Memory>;
  /** The deck's previous round, whose misses Mix asks first; null before the first round. */
  readonly lastRoundId: RoundId | null;
  readonly now: Date;
  /** The round's seed: which new cards it draws, and in what order. */
  readonly seed: number;
}

/** `items` shuffled (Fisher–Yates) by `seed`: the same order for the same seed. */
export function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  const random = mulberry32(seed >>> 0);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * The cards a new round asks, in order: the deck's last round's misses
 * first (in deck order, resting or not), whatever the mode, then:
 * - New: cards never answered in this direction, drawn at random (by the
 *   round's seed) from every picked section — never the first section's
 *   cards round after round;
 * - Rehearse: ready cards (rest over), the most overdue relative to their
 *   rest's length first (a missed card still waiting first of all);
 * - Mix: ready cards (as Rehearse), then new ones to fill the count.
 * Empty when the mode has nothing to ask.
 */
export function buildRound(input: BuildRoundInput): CardId[] {
  const { cards, memory, now } = input;
  const size = Math.max(0, Math.floor(input.size));
  const fresh = seededShuffle(
    cards.filter((id) => !memory.has(id)),
    input.seed,
  );
  const ready = () => {
    const overdue = (m: Memory) => {
      if (m.restUntil === null) return Number.POSITIVE_INFINITY;
      const rest = m.restUntil.getTime() - m.lastAnsweredAt.getTime();
      const late = now.getTime() - m.restUntil.getTime();
      return rest <= 0 ? Number.POSITIVE_INFINITY : late / rest;
    };
    const rows = cards.flatMap((id, i) => {
      const m = memory.get(id);
      return m !== undefined && isReady(m, now)
        ? [{ id, i, overdue: overdue(m) }]
        : [];
    });
    rows.sort((a, b) =>
      a.overdue === b.overdue ? a.i - b.i : b.overdue - a.overdue,
    );
    return rows.map((r) => r.id);
  };
  // The last round's misses lead every mode: the finish screen says they
  // come first whichever mode is picked next.
  const misses =
    input.lastRoundId === null
      ? []
      : cards.filter(
          (id) => memory.get(id)?.lastMissedRoundId === input.lastRoundId,
        );
  let rest: CardId[];
  switch (input.mode) {
    case "new":
      rest = fresh;
      break;
    case "rehearse":
      rest = ready();
      break;
    case "mix":
      rest = [...ready(), ...fresh];
      break;
  }
  const order = [...new Set([...misses, ...rest])];
  return order.slice(0, size);
}
