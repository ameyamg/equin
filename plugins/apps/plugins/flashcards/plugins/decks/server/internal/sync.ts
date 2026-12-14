import { Rank } from "@plugins/primitives/plugins/rank/core";
import {
  DECK_DOCUMENT_BOUNDS,
  type CardId,
  type CardJson,
  type DeckModel,
  type DeckDocument,
  type DeckDocumentSection,
  type NodeId,
} from "../../core";
import {
  mintCardId,
  mintNodeId,
  placementKey,
  sameJson,
  type DeckState,
  type NodeState,
} from "./state";

/** A section of a document, flattened: its title path names it. */
interface FlatSection {
  /** The titles from the root down to it, as one key (`pathKey`). */
  path: string;
  parentPath: string | null;
  title: string;
  example: string | null;
  notes: string | null;
}

/** A document checked against the deck's fields: what an import makes the deck. */
export interface FlatDocument {
  /** In document order (a parent before its children). */
  sections: FlatSection[];
  /** Each card once, by its identity, in first-seen order: its checked payload. */
  cards: Map<string, CardJson>;
  /** Each section's cards in order, by identity. */
  placements: Map<string, string[]>;
}

export type FlattenResult =
  { ok: true; doc: FlatDocument } | { ok: false; problems: string[] };

/** The titles as one key: their JSON, so no title (whatever it holds) makes two paths one. */
const pathKey = (titles: readonly string[]) => JSON.stringify(titles);
const pathLabel = (path: string) => (JSON.parse(path) as string[]).join(" › ");

/** At most this many problems are named; the rest are counted. */
const PROBLEMS_SHOWN = 30;

/**
 * Check a deck document against the deck's fields: every payload checked by
 * them, sibling titles unique (a section is named by its title path), a
 * card met twice (the same identity) the same both times, the deck's bounds
 * held. Pure.
 */
export function flattenDocument(
  doc: DeckDocument,
  model: DeckModel,
): FlattenResult {
  const problems: string[] = [];
  const sections: FlatSection[] = [];
  const cards = new Map<string, CardJson>();
  const placements = new Map<string, string[]>();
  let placementCount = 0;
  const walk = (
    list: readonly DeckDocumentSection[],
    parent: readonly string[],
  ): void => {
    const seen = new Set<string>();
    for (const s of list) {
      const titles = [...parent, s.title];
      const path = pathKey(titles);
      if (seen.has(s.title)) {
        problems.push(
          `two sections "${pathLabel(path)}": sibling titles must differ (a section is matched by its title path)`,
        );
        continue;
      }
      seen.add(s.title);
      sections.push({
        path,
        parentPath: parent.length === 0 ? null : pathKey(parent),
        title: s.title,
        example: s.example ?? null,
        notes: s.notes ?? null,
      });
      const here: string[] = [];
      for (const [i, raw] of (s.cards ?? []).entries()) {
        const checked = model.checkCard(raw);
        if (!checked.ok) {
          for (const p of checked.problems)
            problems.push(`${pathLabel(path)}, card ${i + 1}: ${p}`);
          continue;
        }
        const identity = model.identity(checked.payload);
        const earlier = cards.get(identity);
        if (earlier === undefined) cards.set(identity, checked.payload);
        else if (!sameJson(earlier, checked.payload))
          problems.push(
            `${pathLabel(path)}, card ${i + 1}: "${identity}" is met again with another payload (one card, one payload, however many sections hold it)`,
          );
        if (here.includes(identity))
          problems.push(
            `${pathLabel(path)}, card ${i + 1}: "${identity}" twice in one section`,
          );
        else here.push(identity);
      }
      placements.set(path, here);
      placementCount += here.length;
      walk(s.sections ?? [], titles);
    }
  };
  walk(doc.sections, []);
  if (sections.length > DECK_DOCUMENT_BOUNDS.sections)
    problems.push(
      `${sections.length} sections: a deck holds at most ${DECK_DOCUMENT_BOUNDS.sections}`,
    );
  if (cards.size > DECK_DOCUMENT_BOUNDS.cards)
    problems.push(
      `${cards.size} cards: a deck holds at most ${DECK_DOCUMENT_BOUNDS.cards}`,
    );
  if (placementCount > DECK_DOCUMENT_BOUNDS.placements)
    problems.push(
      `${placementCount} card placements: a deck holds at most ${DECK_DOCUMENT_BOUNDS.placements}`,
    );
  if (problems.length > 0)
    return {
      ok: false,
      problems:
        problems.length <= PROBLEMS_SHOWN
          ? problems
          : [
              ...problems.slice(0, PROBLEMS_SHOWN),
              `… and ${problems.length - PROBLEMS_SHOWN} more`,
            ],
    };
  return { ok: true, doc: { sections, cards, placements } };
}

/** Ranks for `n` items in order: the same every time, so an unchanged order writes nothing. */
const ranksFor = (n: number): string[] =>
  Rank.nBetween(null, null, n).map((r) => r.toString());

/** Each section of `state` by its title path. */
function pathsOf(state: DeckState): Map<string, NodeId> {
  const out = new Map<string, NodeId>();
  const titles = (n: NodeState): string[] => {
    const parent = n.parentId === null ? null : state.nodes.get(n.parentId);
    return parent === null || parent === undefined
      ? [n.title]
      : [...titles(parent), n.title];
  };
  for (const n of state.nodes.values()) {
    const path = pathKey(titles(n));
    // Two sibling sections of one title (allowed by the ops tools): the
    // document names one of them; the other is removed and made anew.
    if (!out.has(path)) out.set(path, n.id);
  }
  return out;
}

/**
 * The cards of `before` a document holds with a payload other than the
 * stored one, or not at all yet: what must be derived before the import.
 */
export function payloadsToDerive(
  before: DeckState,
  doc: FlatDocument,
  model: DeckModel,
): Map<string, CardJson> {
  const stored = new Map<string, CardJson>();
  for (const c of before.cards.values())
    stored.set(model.identity(c.payload), c.payload);
  const out = new Map<string, CardJson>();
  for (const [identity, payload] of doc.cards) {
    const was = stored.get(identity);
    if (was === undefined || !sameJson(was, payload))
      out.set(identity, payload);
  }
  return out;
}

export type SyncResult =
  { ok: true; state: DeckState; kept: number } | { ok: false; problem: string };

/** How many removed cards a refusal names; the rest are counted. */
const REMOVED_SHOWN = 10;

/**
 * The deck `before` made exactly the document: a section keeps its id when
 * its title path is unchanged, a card when its identity is (so its memory),
 * with its derived data while its payload is unchanged. What the document
 * no longer holds is removed — and a removed card takes the user's memory of
 * it, which no restore brings back — so the caller states how many cards it
 * removes (`removeCards`, 0 for none): any other count is refused, naming
 * the cards. An empty or truncated document is that case, never a silent
 * wipe. Pure: `derived` holds, by identity, what was derived for every
 * payload `payloadsToDerive` named.
 */
export function syncToDocument(
  before: DeckState,
  doc: FlatDocument,
  model: DeckModel,
  derived: ReadonlyMap<string, CardJson | null>,
  { removeCards }: { removeCards: number },
): SyncResult {
  const nodeByPath = pathsOf(before);
  const cardByIdentity = new Map<string, CardId>();
  for (const c of before.cards.values())
    cardByIdentity.set(model.identity(c.payload), c.id);

  const after: DeckState = {
    id: before.id,
    name: before.name,
    fields: before.fields,
    nodes: new Map(),
    cards: new Map(),
    placements: new Map(),
  };

  // Sections: ranked by their order among their siblings.
  const siblings = new Map<string | null, FlatSection[]>();
  for (const s of doc.sections) {
    const list = siblings.get(s.parentPath) ?? [];
    list.push(s);
    siblings.set(s.parentPath, list);
  }
  const idOfPath = new Map<string, NodeId>();
  for (const s of doc.sections) {
    const id = nodeByPath.get(s.path) ?? mintNodeId();
    idOfPath.set(s.path, id);
  }
  for (const list of siblings.values()) {
    const ranks = ranksFor(list.length);
    for (const [i, s] of list.entries()) {
      const id = idOfPath.get(s.path)!;
      after.nodes.set(id, {
        id,
        parentId: s.parentPath === null ? null : idOfPath.get(s.parentPath)!,
        title: s.title,
        rank: ranks[i]!,
        example: s.example,
        notes: s.notes,
      });
    }
  }

  // Cards: the same identity keeps its id, origin and (unchanged payload) derived data.
  let kept = 0;
  const idOfIdentity = new Map<string, CardId>();
  for (const [identity, payload] of doc.cards) {
    const existingId = cardByIdentity.get(identity);
    const existing =
      existingId === undefined ? undefined : before.cards.get(existingId);
    let d: CardJson | null;
    if (existing !== undefined && sameJson(existing.payload, payload))
      d = existing.derived;
    else if (derived.has(identity)) d = derived.get(identity) ?? null;
    else
      return {
        ok: false,
        problem: `card "${identity}" changed while the import ran; import again`,
      };
    const id = existing?.id ?? mintCardId();
    if (existing !== undefined) kept++;
    idOfIdentity.set(identity, id);
    after.cards.set(id, {
      id,
      payload,
      derived: d,
      origin: existing?.origin ?? "authored",
    });
  }

  const removed = [...before.cards.values()].filter(
    (c) => !after.cards.has(c.id),
  );
  if (removed.length !== removeCards) {
    const named = removed
      .slice(0, REMOVED_SHOWN)
      .map((c) => `  - ${model.summary(c.payload)}`);
    if (removed.length > REMOVED_SHOWN)
      named.push(`  - … and ${removed.length - REMOVED_SHOWN} more`);
    return {
      ok: false,
      problem:
        removed.length === 0
          ? `\`removeCards\` is ${removeCards}, but this import removes no card: leave it out`
          : [
              `this import removes ${removed.length} of the deck's ${before.cards.size} cards${removeCards === 0 ? "" : ` (\`removeCards\` said ${removeCards})`}, and with them the user's memory of each — restoring the deck's history brings a card back, not its memory:`,
              ...named,
              `If that is meant, import again with \`removeCards: ${removed.length}\`; else fix the document (an empty or cut-short file removes what it no longer holds).`,
            ].join("\n"),
    };
  }

  // Placements: each section's cards in document order.
  for (const [path, identities] of doc.placements) {
    const nodeId = idOfPath.get(path)!;
    const ranks = ranksFor(identities.length);
    for (const [i, identity] of identities.entries()) {
      const cardId = idOfIdentity.get(identity)!;
      after.placements.set(placementKey(cardId, nodeId), {
        cardId,
        nodeId,
        rank: ranks[i]!,
      });
    }
  }
  return { ok: true, state: after, kept };
}
