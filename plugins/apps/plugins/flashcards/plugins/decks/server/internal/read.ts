import { count } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { type CardId, type CardKind, type NodeId } from "../../core";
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
export async function renderDeckList(): Promise<string> {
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
  if (decks.length === 0)
    return 'No decks yet. Create one with `flashcards_write_deck({ deck: "<name>", create: { kind }, ops })`.';
  return [
    `${decks.length} decks:`,
    ...decks.map(
      (d) => `- "${d.name}" ${d.id} — ${d.kind}, ${sizes.get(d.id) ?? 0} cards`,
    ),
  ].join("\n");
}

/** `flashcards_read_deck({ deck, node? })`: the deck's tree (or one section's) with its cards. */
export async function renderDeck(
  deckRef: string,
  nodeRef: string | undefined,
): Promise<string> {
  const found = await findDeck(deckRef);
  if (found === null)
    return `No deck "${deckRef}". Call without \`deck\` to list them.`;
  const state = await loadDeckState(db, found.id, { lock: false });
  if (state === null) return `No deck "${deckRef}".`;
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
    if (n === undefined) return `No section "${nodeRef}" in "${state.name}".`;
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
  const lines: string[] = [
    `Deck "${state.name}" ${state.id} — kind \`${state.kind}\`, ${state.cards.size} cards, ${state.nodes.size} sections.`,
  ];
  if (kind === null)
    lines.push(`(No card kind \`${state.kind}\` here: payloads shown raw.)`);
  else lines.push(...kindLines([kind]));
  if (!listCards)
    lines.push(
      `${covered.size} cards here: listed per section only; read one section (\`node\`) to see its cards.`,
    );
  lines.push("");
  const render = (n: NodeState, depth: number) => {
    const pad = "  ".repeat(depth);
    const own = cardsIn.get(n.id) ?? [];
    lines.push(`${pad}- ${n.id} "${n.title}" (${own.length} cards)`);
    if (n.example !== null) lines.push(`${pad}  example: ${n.example}`);
    if (n.notes !== null)
      lines.push(`${pad}  notes: ${n.notes.replace(/\n/g, ` / `)}`);
    if (listCards)
      for (const p of own) {
        const elsewhere = (sectionsOf.get(p.cardId) ?? [])
          .filter((x) => x !== n.id)
          .map((x) => `"${state.nodes.get(x)?.title}"`);
        const origin =
          state.cards.get(p.cardId)!.origin === "generated"
            ? " [generated]"
            : "";
        lines.push(
          `${pad}  · ${p.cardId} ${summary(p.cardId)}${origin}${elsewhere.length > 0 ? ` (also in ${elsewhere.join(", ")})` : ""}`,
        );
      }
    for (const c of children.get(n.id) ?? []) render(c, depth + 1);
  };
  roots.forEach((n) => render(n, 0));
  if (roots.length === 0) lines.push("(no sections yet)");
  return lines.join("\n");
}
