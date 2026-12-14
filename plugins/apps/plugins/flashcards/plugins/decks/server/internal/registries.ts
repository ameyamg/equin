import { defineServerContribution } from "@plugins/framework/plugins/server-core/core";
import {
  compileDeck,
  type CardJson,
  type DeckFields,
  type DeckModel,
  type DeckSourceFormat,
  type FieldType,
} from "../../core";

/** What a derive made of one source value, or why that value is refused. */
export type DeriveValue =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly problems: readonly string[] };

/** What a write's derives made for one card: its `derived`, or why the card is refused. */
export type DeriveResult =
  | { readonly ok: true; readonly derived: CardJson | null }
  | { readonly ok: false; readonly problems: readonly string[] };

/**
 * The server half of a write-computed field type (`computed: { when:
 * "write" }`): what it makes from its source values when cards are written
 * (Toki Pona's sitelen sitelen SVG). Takes a whole write's values at once,
 * one result each in order, so it loads what it needs once per write.
 */
export interface FieldDerive {
  /** The field type id it derives. */
  readonly type: string;
  readonly derive: (sources: readonly unknown[]) => Promise<DeriveValue[]>;
}

/** What a generator is given: the lesson and the deck around it. */
export interface GenerateInput {
  /** How many new cards to answer (at most; fewer when too few pass the generator's own check). */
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

/** A card a generator wrote and threw away, and why. */
export interface RefusedCard {
  readonly text: string;
  readonly reason: string;
}

/** What a generator answered: the payloads to write, and the ones it refused. */
export interface GenerateAnswer {
  readonly payloads: readonly CardJson[];
  readonly refused: readonly RefusedCard[];
}

/** More cards for a lesson, written by a model ("10 more"): a deck names it in `generate.by`. */
export interface Generator {
  readonly id: string;
  readonly generate: (input: GenerateInput) => Promise<GenerateAnswer>;
}

/** A ready-made deck's fields, by id (`create: { template }`). */
export interface DeckTemplate {
  readonly id: string;
  readonly label: string;
  readonly fields: DeckFields;
}

/**
 * A derive could not run at all right now (its renderer is still being
 * installed): the write is refused with this message, and nothing is written.
 */
export class DeriveUnavailableError extends Error {
  override name = "DeriveUnavailableError";
}

export const FlashcardsServer = {
  /**
   * `FlashcardsServer.FieldType({ type })` — every field type a deck's field
   * may be. Portable: declared on every host, so checking a card, a deck's
   * fields or its faces never depends on a `machine/` half.
   */
  FieldType: defineServerContribution<{ type: FieldType }>(
    "flashcards.field-type",
    { docLabel: (t) => t.type.id },
  ),
  /**
   * `FlashcardsServer.FieldDerive({ type, derive })` — what a write-computed
   * field type makes on write. Partial: it may live in a machine/ half a
   * browser host does not boot; a write needing one that is not here is
   * refused (or, for a fixture, leaves the field unfilled).
   */
  FieldDerive: defineServerContribution<FieldDerive>(
    "flashcards.field-derive",
    {
      docLabel: (d) => d.type,
      partial: {
        reason:
          "a derive (a renderer) may live in a machine/ half a browser host does not boot; a write needing it is refused",
      },
    },
  ),
  /** `FlashcardsServer.Generator({ id, generate })` — "10 more" for a lesson. */
  Generator: defineServerContribution<Generator>("flashcards.generator", {
    docLabel: (g) => g.id,
    partial: {
      reason:
        'a generator calls a model through the computer: a browser host has none, and its decks offer no "10 more"',
    },
  }),
  /** `FlashcardsServer.Template({ template })` — a deck's fields by name, for the tools' `create`. */
  Template: defineServerContribution<{ template: DeckTemplate }>(
    "flashcards.template",
    { docLabel: (t) => t.template.id },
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

/** The field type `id`, or undefined when no plugin here declares it. */
export function fieldTypeOf(id: string): FieldType | undefined {
  return FlashcardsServer.FieldType.getContributions().find(
    (t) => t.type.id === id,
  )?.type;
}

/** Every field type declared here. */
export function fieldTypes(): FieldType[] {
  return FlashcardsServer.FieldType.getContributions().map((t) => t.type);
}

/** A deck's fields compiled against this host's field types (throws when one is missing). */
export function deckModelOf(fields: DeckFields): DeckModel {
  return compileDeck(fields, fieldTypeOf);
}

/** The template `id`, or null. */
export function templateOf(id: string): DeckTemplate | null {
  return (
    FlashcardsServer.Template.getContributions().find(
      (t) => t.template.id === id,
    )?.template ?? null
  );
}

/** Every template declared here. */
export function templates(): DeckTemplate[] {
  return FlashcardsServer.Template.getContributions().map((t) => t.template);
}

/** The generator `id`, or null when none here (a browser host). */
export function generatorOf(id: string): Generator | null {
  return (
    FlashcardsServer.Generator.getContributions().find((g) => g.id === id) ??
    null
  );
}

/**
 * Derive every card's write-computed fields (null `derived` when the deck has
 * none). Problems come back per card index. `missing: "skip"` leaves a field
 * whose derive is not on this host unfilled (a fixture's, on a browser host);
 * by default its absence refuses the write (`DeriveUnavailableError`).
 */
export async function deriveCards(
  model: DeckModel,
  payloads: readonly CardJson[],
  opts: { missing?: "refuse" | "skip" } = {},
): Promise<DeriveResult[]> {
  const derived: Record<string, unknown>[] = payloads.map(() => ({}));
  const problems: string[][] = payloads.map(() => []);
  for (const field of model.derivedFields) {
    const derive = FlashcardsServer.FieldDerive.getContributions().find(
      (d) => d.type === field.type,
    );
    if (derive === undefined) {
      if (opts.missing === "skip") continue;
      throw new DeriveUnavailableError(
        `field \`${field.id}\` (${field.type}) is made on the computer, which this host has not: nothing was written`,
      );
    }
    const at = payloads.flatMap((p, i) =>
      p[field.source!] === undefined ? [] : [i],
    );
    if (at.length === 0) continue;
    const out = await derive.derive(at.map((i) => payloads[i]![field.source!]));
    if (out.length !== at.length)
      throw new Error(
        `field type ${field.type}: derive answered ${out.length} results for ${at.length} values`,
      );
    for (const [j, r] of out.entries()) {
      const i = at[j]!;
      if (r.ok) derived[i]![field.id] = r.value;
      else for (const p of r.problems) problems[i]!.push(`${field.id}: ${p}`);
    }
  }
  return payloads.map((_, i) =>
    problems[i]!.length > 0
      ? { ok: false, problems: problems[i]! }
      : {
          ok: true,
          derived: Object.keys(derived[i]!).length === 0 ? null : derived[i]!,
        },
  );
}

/** The fields at least one of `cards` fills, in the deck's field order. */
export function filledFieldsOf(
  model: DeckModel,
  cards: Iterable<{ payload: CardJson; derived: CardJson | null }>,
): string[] {
  const filled = new Set<string>();
  for (const c of cards)
    for (const id of model.fills(c.payload, c.derived)) filled.add(id);
  return model.fields.fields.filter((f) => filled.has(f.id)).map((f) => f.id);
}
