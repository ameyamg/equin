import { defineServerContribution } from "@plugins/framework/plugins/server-core/core";
import type { CardJson, CardKind } from "../../core";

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
};

/** The server half of kind `id`, or null when no plugin here declares it. */
export function cardKindOf(id: string): ServerCardKind | null {
  return (
    FlashcardsServer.CardKind.getContributions().find(
      (k) => k.kind.id === id,
    ) ?? null
  );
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
