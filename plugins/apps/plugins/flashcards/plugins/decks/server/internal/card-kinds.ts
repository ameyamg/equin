import { defineServerContribution } from "@plugins/framework/plugins/server-core/core";
import type { CardJson, CardKind, DeckSourceFormat } from "../../core";

/** What a kind derived for one payload, or why that payload is refused. */
export type DeriveResult =
  | { readonly ok: true; readonly derived: CardJson | null }
  | { readonly ok: false; readonly problems: readonly string[] };

/**
 * A card kind as a write sees it: the kind (its payload check, identity and
 * faces — every host knows it) and what it computes when cards are written,
 * where it can run (`CardKindWriter`, a desktop's `machine/` half): `derive`
 * (Toki Pona: its sitelen sitelen SVG) takes a whole write's payloads at
 * once, one result each in order, so a kind loads what it needs once per
 * write. A host without the writer writes the kind's cards with nothing
 * derived (their faces draw without it).
 */
export interface ServerCardKind {
  readonly kind: CardKind;
  readonly derive?: (payloads: readonly CardJson[]) => Promise<DeriveResult[]>;
  /**
   * More cards for a lesson, written by a model — only where the kind's
   * writer runs, and only for a kind that declares `generates` (asserted).
   */
  readonly generate?: (input: GenerateInput) => Promise<GenerateAnswer>;
}

/** What a kind computes on write, where it can run: the `CardKindWriter` contribution. */
export interface CardKindWriterSpec {
  /** The kind it writes for — the same object its `CardKind` contribution declares. */
  readonly kind: CardKind;
  readonly derive?: ServerCardKind["derive"];
  readonly generate?: ServerCardKind["generate"];
}

/** What a kind's `generate` is given: the lesson and the deck around it. */
export interface GenerateInput {
  /** How many new cards to answer (at most; fewer when too few pass the kind's own check). */
  readonly count: number;
  readonly lesson: {
    readonly title: string;
    readonly notes: string | null;
    readonly example: string | null;
  };
  /** The cards already in the lesson (never written again). */
  readonly lessonCards: readonly CardJson[];
  /** The cards of the lessons before it (its earlier siblings, and what is under them). */
  readonly earlierCards: readonly CardJson[];
  /** The deck's cards the user has answered at least once, in any direction. */
  readonly metCards: readonly CardJson[];
  /** Every card of the deck (what a card may be built from). */
  readonly deckCards: readonly CardJson[];
  /** Says who the model call is for (the call log). */
  readonly source: { readonly deckId: string; readonly nodeId: string };
}

/** A card a kind's `generate` wrote and threw away, and why. */
export interface RefusedCard {
  readonly text: string;
  readonly reason: string;
}

/** What a kind's `generate` answered: the payloads to write, and the ones it refused. */
export interface GenerateAnswer {
  readonly payloads: readonly CardJson[];
  readonly refused: readonly RefusedCard[];
}

/**
 * A kind's derive could not run at all right now (its renderer is still being
 * installed): the write is refused with this message, and nothing is written.
 */
export class CardKindUnavailableError extends Error {
  override name = "CardKindUnavailableError";
}

export const FlashcardsServer = {
  /**
   * `FlashcardsServer.CardKind({ kind })` — every kind a deck may be, from
   * the kind's portable `server/` half, so every host that serves decks
   * knows every kind (a complete list: the browser-host coverage guard
   * refuses a host booting the decks without one of its contributors). The
   * tools, the settings and the history restore read them through
   * `cardKindOf` only, never naming one.
   */
  CardKind: defineServerContribution<{ kind: CardKind }>(
    "flashcards.card-kind",
    { docLabel: (k) => k.kind.id },
  ),
  /**
   * `FlashcardsServer.CardKindWriter({ kind, derive?, generate? })` — what a
   * kind computes when its cards are written, contributed where it can run
   * (Toki Pona's renderer and model call: its `machine/` half). `cardKindOf`
   * joins it to the kind's `CardKind`.
   */
  CardKindWriter: defineServerContribution<CardKindWriterSpec>(
    "flashcards.card-kind-writer",
    {
      docLabel: (w) => w.kind.id,
      partial: {
        reason:
          "a writer may live in a machine/ half a browser host does not boot; there the kind's cards are written with nothing derived, and generating is needsMachine",
      },
    },
  ),
  /**
   * `FlashcardsServer.SourceFormat({ format })` — every file format
   * `flashcards_import_deck` reads besides the deck document, found by the
   * file's `"format"` field (`sourceFormatOf`), never named by the tool.
   */
  SourceFormat: defineServerContribution<{ format: DeckSourceFormat }>(
    "flashcards.source-format",
    { docLabel: (f) => f.format.id },
  ),
};

/** The source format a file's `"format"` field names, or null when none here reads it. */
export function sourceFormatOf(id: string): DeckSourceFormat | null {
  return (
    FlashcardsServer.SourceFormat.getContributions().find(
      (f) => f.format.id === id,
    )?.format ?? null
  );
}

/** Every source format declared here. */
export function sourceFormats(): DeckSourceFormat[] {
  return FlashcardsServer.SourceFormat.getContributions().map((f) => f.format);
}

/**
 * Kind `id` as a write sees it — its `CardKind` joined to its
 * `CardKindWriter` when this host has one — or null when no plugin here
 * declares the kind.
 */
export function cardKindOf(id: string): ServerCardKind | null {
  const found = FlashcardsServer.CardKind.getContributions().find(
    (k) => k.kind.id === id,
  );
  const writers = FlashcardsServer.CardKindWriter.getContributions().filter(
    (w) => w.kind.id === id,
  );
  if (found === undefined) {
    if (writers.length > 0)
      throw new Error(
        `card kind ${id}: a CardKindWriter is contributed, but no CardKind declares the kind`,
      );
    return null;
  }
  if (writers.length > 1)
    throw new Error(`card kind ${id}: ${writers.length} CardKindWriters`);
  const writer = writers[0];
  if (writer === undefined) return { kind: found.kind };
  if (writer.kind !== found.kind)
    throw new Error(
      `card kind ${id}: its CardKindWriter names another kind object than its CardKind`,
    );
  if (writer.generate !== undefined && found.kind.generates === undefined)
    throw new Error(
      `card kind ${id}: \`generate\` (writer) is declared but its core declares no \`generates\``,
    );
  return {
    kind: found.kind,
    ...(writer.derive === undefined ? {} : { derive: writer.derive }),
    ...(writer.generate === undefined ? {} : { generate: writer.generate }),
  };
}

/** Every kind declared here, by id. */
export function cardKindIds(): string[] {
  return FlashcardsServer.CardKind.getContributions().map((k) => k.kind.id);
}

/**
 * Derive every payload with `kind`'s `derive` (null each when it derives
 * nothing). Problems come back per payload index.
 */
export async function deriveAll(
  kind: ServerCardKind,
  payloads: readonly CardJson[],
): Promise<DeriveResult[]> {
  if (kind.derive === undefined)
    return payloads.map(() => ({ ok: true, derived: null }));
  if (payloads.length === 0) return [];
  const out = await kind.derive(payloads);
  if (out.length !== payloads.length)
    throw new Error(
      `card kind ${kind.kind.id}: derive answered ${out.length} results for ${payloads.length} payloads`,
    );
  return out;
}
