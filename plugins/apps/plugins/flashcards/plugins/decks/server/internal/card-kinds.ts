import { defineServerContribution } from "@plugins/framework/plugins/server-core/core";
import type { CardJson, CardKind, DeckSourceFormat } from "../../core";

/** What a kind derived for one payload, or why that payload is refused. */
export type DeriveResult =
  | { readonly ok: true; readonly derived: CardJson | null }
  | { readonly ok: false; readonly problems: readonly string[] };

/**
 * A card kind's server half: the kind, and what it derives from a payload
 * when a card is written (Toki Pona: its sitelen sitelen SVG). `derive`
 * takes a whole write's payloads at once, one result each in order, so a
 * kind loads what it needs once per write.
 */
export interface ServerCardKind {
  readonly kind: CardKind;
  readonly derive?: (payloads: readonly CardJson[]) => Promise<DeriveResult[]>;
  /**
   * More cards for a lesson, written by a model — present exactly when the
   * kind declares `generates` (asserted on registration).
   */
  readonly generate?: (input: GenerateInput) => Promise<GenerateAnswer>;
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
   * `FlashcardsServer.CardKind({ kind, derive? })` — every kind a deck may
   * be. The tools and the history restore read them through `cardKindOf`
   * only, never naming one.
   */
  CardKind: defineServerContribution<ServerCardKind>("flashcards.card-kind", {
    docLabel: (k) => k.kind.id,
    partial: {
      reason:
        "a kind's server half may live in a machine/ half a browser host does not boot; a deck of a kind not here is refused, never written",
    },
  }),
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

/** The server half of kind `id`, or null when no plugin here declares it. */
export function cardKindOf(id: string): ServerCardKind | null {
  const found =
    FlashcardsServer.CardKind.getContributions().find(
      (k) => k.kind.id === id,
    ) ?? null;
  if (found !== null) assertGenerateDeclared(found);
  return found;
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

/**
 * A kind offers generation on the page (`kind.generates`, core) exactly when
 * its server half can run it (`generate`).
 * No flaw: the page half and the server half are two runtimes' contributions.
 */
function assertGenerateDeclared(k: ServerCardKind): void {
  if ((k.kind.generates === undefined) !== (k.generate === undefined))
    throw new Error(
      `card kind ${k.kind.id}: \`generates\` (core) and \`generate\` (server) must be declared together`,
    );
}
