import { count, eq } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { recordVersion } from "@plugins/history/plugins/engine/server";
import {
  DECK_HISTORY_SOURCE,
  describeDeckChanges,
  type DeckChanges,
  DECKS_MAX,
  deckIdKind,
  type CardJson,
  type CardKind,
  type DeckDocument,
  type DeckId,
} from "../../core";
import {
  CardKindUnavailableError,
  cardKindIds,
  cardKindOf,
  deriveAll,
  type ServerCardKind,
} from "./card-kinds";
import { flattenDocument, payloadsToDerive, syncToDocument } from "./sync";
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

type Refused = Extract<WriteDeckOutcome, { kind: "refused" }>;

const refused = (...problems: string[]): Refused => ({
  kind: "refused",
  problems,
});

/** What a write did, as the deck tools' answers and the history label say it. */
export function deckChanges(diff: DeckDiff, created: boolean): DeckChanges {
  return {
    created,
    renamed: diff.renamed,
    sections: diff.nodes,
    cards: diff.cards,
    placements: diff.placements,
  };
}

/**
 * `flashcards_write_deck`'s work: check every payload with the deck's kind,
 * derive what the kind derives, then apply the ops in ONE transaction holding
 * the deck's row, and record the result as a version of the deck's history.
 */
export async function writeDeck(
  input: WriteDeckInput,
): Promise<WriteDeckOutcome> {
  const target = await resolveTarget(input.deck, input.create);
  if (target.kind === "refused") return target;
  const kind = target.serverKind;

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

  return commitDeck(
    target,
    input.deck,
    input.by ?? "flashcards_write_deck",
    (before) => {
      const applied = applyOps(before, kind.kind, input.ops, payloads, derived);
      return applied.ok
        ? { ok: true, state: applied.state, refs: applied.refs }
        : applied;
    },
  );
}

/** The deck a write targets (found, or to create) and its kind, or why there is none. */
type Target =
  | {
      kind: "target";
      serverKind: ServerCardKind;
      found: { id: DeckId; name: string; kind: string } | null;
      kindId: string;
    }
  | Refused;

async function resolveTarget(
  deck: string,
  create: { kind: string } | undefined,
  given?: ServerCardKind,
): Promise<Target> {
  const found = await findDeck(deck);
  if (create !== undefined && found !== null)
    return refused(
      `a deck named "${deck}" already exists (${found.id}): leave out \`create\` to edit it`,
    );
  if (create === undefined && found === null)
    return refused(
      `no deck "${deck}": pass \`create: { kind }\` to create it (kinds: ${cardKindIds().join(", ") || "none"})`,
    );
  if (create !== undefined && deckIdKind.is(deck))
    return refused("a new deck's `deck` is its name, not an id");
  const kindId = found?.kind ?? create!.kind;
  if (given !== undefined && given.kind.id !== kindId)
    return refused(
      `deck "${deck}" is a ${kindId} deck; the given kind is ${given.kind.id}`,
    );
  const kind = given ?? cardKindOf(kindId);
  if (kind === null)
    return refused(
      `no card kind "${kindId}" here (kinds: ${cardKindIds().join(", ") || "none"})`,
    );
  return { kind: "target", serverKind: kind, found, kindId };
}

/** What a write makes of the deck's content, or why it is refused. */
type Change =
  | { ok: true; state: DeckState; refs: Record<string, string> }
  | { ok: false; problem: string };

/**
 * Create the deck when the target is new, then apply `change` to its
 * content in ONE transaction holding the deck's row, write the difference
 * and record it as a version of the deck's history labelled `by: <diff>`.
 * Any refusal (from `change` too) writes nothing — a deck this call created
 * included.
 */
async function commitDeck(
  target: Extract<Target, { kind: "target" }>,
  deckName: string,
  by: string,
  change: (before: DeckState) => Change,
): Promise<WriteDeckOutcome> {
  const { found, kindId, serverKind: kind } = target;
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
          name: deckName,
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
        return refused(`deck "${deckName}" was deleted meanwhile`);
      const applied = change(before);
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
      label: `${by}: ${describeDeckChanges(deckChanges(outcome.diff, outcome.created))}`,
    });
  return outcome;
}

export interface ImportDeckInput {
  deck: string;
  create?: { kind: string };
  document: DeckDocument;
  /**
   * The card kind the document's cards are, when it says (a source format's):
   * a deck of another kind is refused.
   */
  documentKind?: string;
  /**
   * How many of the deck's cards this import removes — 0 when it must remove
   * none. Any other count refuses the import, naming the cards
   * (`syncToDocument`): a removed card takes the user's memory of it.
   */
  removeCards: number;
  /** Who imports, as the history version's label starts. */
  by: string;
  /**
   * Write with this kind's core alone — its payload check and identity,
   * deriving nothing — in place of the server half this host declares: a
   * fixture's, on a host without that half (a browser host's seed; Toki
   * Pona's renderer is machine/ only, so its cards are written without a
   * picture).
   */
  kindCore?: CardKind;
}

export type ImportDeckOutcome =
  | (Extract<WriteDeckOutcome, { kind: "written" }> & {
      /** Cards that were in the deck before and still are (their memory kept). */
      kept: number;
      cards: number;
      sections: number;
    })
  | Refused;

/**
 * `flashcards_import_deck`'s work: make the deck exactly `document`
 * (`syncToDocument`): every payload checked by the deck's kind and derived
 * before the transaction (only those new or changed), then one transaction
 * and one history version, like any write.
 */
export async function importDeck(
  input: ImportDeckInput,
): Promise<ImportDeckOutcome> {
  const target = await resolveTarget(
    input.deck,
    input.create,
    input.kindCore === undefined ? undefined : { kind: input.kindCore },
  );
  if (target.kind === "refused") return target;
  const kind = target.serverKind;
  if (input.documentKind !== undefined && input.documentKind !== target.kindId)
    return refused(
      `the file's cards are ${input.documentKind} cards; deck "${input.deck}" is a ${target.kindId} deck`,
    );
  const flat = flattenDocument(input.document, kind.kind);
  if (!flat.ok) return refused(...flat.problems);
  const current =
    target.found === null ? null : await readDeckState(target.found.id);
  const toDerive = payloadsToDerive(
    current ?? emptyState(),
    flat.doc,
    kind.kind,
  );
  const identities = [...toDerive.keys()];
  let results;
  try {
    results = await deriveAll(
      kind,
      identities.map((i) => toDerive.get(i)!),
    );
  } catch (err) {
    if (err instanceof CardKindUnavailableError) return refused(err.message);
    throw err;
  }
  const derived = new Map<string, CardJson | null>();
  const problems: string[] = [];
  for (const [j, r] of results.entries()) {
    if (r.ok) derived.set(identities[j]!, r.derived);
    else
      for (const p of r.problems)
        problems.push(`card "${identities[j]}": ${p}`);
  }
  if (problems.length > 0) return refused(...problems);

  let kept = 0;
  const outcome = await commitDeck(target, input.deck, input.by, (before) => {
    const synced = syncToDocument(before, flat.doc, kind.kind, derived, {
      removeCards: input.removeCards,
    });
    if (!synced.ok) return synced;
    kept = synced.kept;
    return { ok: true, state: synced.state, refs: {} };
  });
  if (outcome.kind === "refused") return outcome;
  return {
    ...outcome,
    kept,
    cards: flat.doc.cards.size,
    sections: flat.doc.sections.length,
  };
}

/** A deck with nothing in it: what a deck the import creates holds before. */
function emptyState(): DeckState {
  return {
    id: deckIdKind.mint(),
    name: "",
    kind: "",
    nodes: new Map(),
    cards: new Map(),
    placements: new Map(),
  };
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
