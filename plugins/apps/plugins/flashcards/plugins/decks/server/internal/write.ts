import { count, eq } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { recordVersion } from "@plugins/history/plugins/engine/server";
import {
  DECK_HISTORY_SOURCE,
  DECKS_MAX,
  deckIdKind,
  type CardJson,
  type DeckId,
} from "../../core";
import {
  CardKindUnavailableError,
  cardKindIds,
  cardKindOf,
  deriveAll,
} from "./card-kinds";
import { applyOps, type DeckOp } from "./ops";
import {
  emptyDiff,
  loadDeckState,
  writeDeckState,
  type DeckDiff,
  type DeckState,
} from "./state";
import { _flashcardsDecks } from "./tables";

/** The deck `id`'s content as it is now (no lock), or null when there is no such deck. */
export function readDeckState(id: DeckId): Promise<DeckState | null> {
  return loadDeckState(db, id, { lock: false });
}

/** A deck as the tools find it: by id, or by its (unique) name. */
export async function findDeck(
  ref: string,
): Promise<{ id: DeckId; name: string; kind: string } | null> {
  const where = deckIdKind.is(ref)
    ? eq(_flashcardsDecks.id, deckIdKind.parse(ref))
    : eq(_flashcardsDecks.name, ref);
  const [row] = await db
    .select({
      id: _flashcardsDecks.id,
      name: _flashcardsDecks.name,
      kind: _flashcardsDecks.kind,
    })
    .from(_flashcardsDecks)
    .where(where);
  return row ?? null;
}

export interface WriteDeckInput {
  deck: string;
  create?: { kind: string };
  ops: readonly DeckOp[];
  /** Who writes, as the history version's label starts (default the tool's name). */
  by?: string;
}

export type WriteDeckOutcome =
  | {
      kind: "written";
      deckId: DeckId;
      name: string;
      created: boolean;
      diff: DeckDiff;
      refs: Record<string, string>;
    }
  | { kind: "refused"; problems: string[] };

const refused = (...problems: string[]): WriteDeckOutcome => ({
  kind: "refused",
  problems,
});

/** One line saying what a write changed (also the history version's label). */
export function describeDiff(diff: DeckDiff, created: boolean): string {
  const parts: string[] = [];
  if (created) parts.push("deck created");
  if (diff.renamed) parts.push("renamed");
  const say = (
    what: string,
    c: { added: number; changed: number; removed: number },
  ) => {
    if (c.added > 0) parts.push(`${c.added} ${what} added`);
    if (c.changed > 0) parts.push(`${c.changed} ${what} changed`);
    if (c.removed > 0) parts.push(`${c.removed} ${what} removed`);
  };
  say("sections", diff.nodes);
  say("cards", diff.cards);
  say("placements", diff.placements);
  return parts.length === 0 ? "nothing changed" : parts.join(", ");
}

/**
 * `flashcards_write_deck`'s work: check every payload with the deck's kind,
 * derive what the kind derives, then apply the ops in ONE transaction holding
 * the deck's row, and record the result as a version of the deck's history.
 */
export async function writeDeck(
  input: WriteDeckInput,
): Promise<WriteDeckOutcome> {
  const found = await findDeck(input.deck);
  if (input.create !== undefined && found !== null)
    return refused(
      `a deck named "${input.deck}" already exists (${found.id}): leave out \`create\` to edit it`,
    );
  if (input.create === undefined && found === null)
    return refused(
      `no deck "${input.deck}": pass \`create: { kind }\` to create it (kinds: ${cardKindIds().join(", ") || "none"})`,
    );
  if (input.create !== undefined && deckIdKind.is(input.deck))
    return refused("a new deck's `deck` is its name, not an id");
  const kindId = found?.kind ?? input.create!.kind;
  const kind = cardKindOf(kindId);
  if (kind === null)
    return refused(
      `no card kind "${kindId}" here (kinds: ${cardKindIds().join(", ") || "none"})`,
    );

  // Check, then derive, every payload the ops write — before any row is touched.
  const problems: string[] = [];
  const payloads = new Map<number, CardJson>();
  for (const [i, op] of input.ops.entries()) {
    if (op.op !== "add_card" && op.op !== "edit_card") continue;
    const checked = kind.kind.checkPayload(op.payload);
    if (checked.ok) payloads.set(i, checked.payload);
    else
      for (const p of checked.problems)
        problems.push(`op ${i} (${op.op}) payload ${p}`);
  }
  // The payloads that parsed are derived even when another was refused, so
  // one answer names every problem of the call.
  const order = [...payloads.keys()];
  let results;
  try {
    results = await deriveAll(
      kind,
      order.map((i) => payloads.get(i)!),
    );
  } catch (err) {
    if (err instanceof CardKindUnavailableError) return refused(err.message);
    throw err;
  }
  const derived = new Map<number, CardJson | null>();
  for (const [j, r] of results.entries()) {
    const i = order[j]!;
    if (r.ok) derived.set(i, r.derived);
    else
      for (const p of r.problems)
        problems.push(`op ${i} (${input.ops[i]!.op}): ${p}`);
  }
  if (problems.length > 0) return refused(...problems);

  const outcome = await db
    .transaction(async (tx) => {
      let before: DeckState | null;
      let created = false;
      if (found === null) {
        const [decks] = await tx.select({ n: count() }).from(_flashcardsDecks);
        if (decks === undefined)
          throw new Error("flashcards: count() answered no row");
        if (decks.n >= DECKS_MAX) return refused(`at most ${DECKS_MAX} decks`);
        const id = deckIdKind.mint();
        const dir = kind.kind.defaultDirection;
        await tx.insert(_flashcardsDecks).values({
          id,
          name: input.deck,
          kind: kindId,
          showFaces: [...dir.show],
          recallFaces: [...dir.recall],
        });
        created = true;
        before = await loadDeckState(tx, id, { lock: true });
      } else {
        before = await loadDeckState(tx, found.id, { lock: true });
      }
      if (before === null)
        return refused(`deck "${input.deck}" was deleted meanwhile`);
      const applied = applyOps(before, kind.kind, input.ops, payloads, derived);
      if (!applied.ok) {
        // Throwing rolls back a deck this call created; the refusal is returned below.
        throw new RefusedInTx(applied.problem);
      }
      if (
        applied.state.name !== before.name &&
        (await findDeckByNameIn(tx, applied.state.name)) !== null
      )
        throw new RefusedInTx(
          `a deck named "${applied.state.name}" already exists`,
        );
      const diff = await writeDeckState(tx, before, applied.state);
      return {
        kind: "written" as const,
        deckId: before.id,
        name: applied.state.name,
        created,
        diff,
        refs: applied.refs,
      };
    })
    .catch((err: unknown) => {
      if (err instanceof RefusedInTx) return refused(err.message);
      throw err;
    });

  if (
    outcome.kind === "written" &&
    (outcome.created || !emptyDiff(outcome.diff))
  )
    await recordVersion(DECK_HISTORY_SOURCE, outcome.deckId, {
      label: `${input.by ?? "flashcards_write_deck"}: ${describeDiff(outcome.diff, outcome.created)}`,
    });
  return outcome;
}

/** A refusal found inside the transaction: thrown to roll it back, answered as a refusal. */
class RefusedInTx extends Error {}

async function findDeckByNameIn(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  name: string,
): Promise<DeckId | null> {
  const [row] = await tx
    .select({ id: _flashcardsDecks.id })
    .from(_flashcardsDecks)
    .where(eq(_flashcardsDecks.name, name));
  return row?.id ?? null;
}
