import { z } from "zod";
import {
  QUALITIES,
  modelQualities,
  type ImageModel,
  type ImageModelCatalog,
  type ImageProviderEntry,
  type Quality,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import { qualityWord } from "./format";

/**
 * One thing a Studio send makes: a model at one of its qualities (`null` for
 * a model with no quality knob). A send is a set of pairs — several are a
 * comparison, one request each.
 */
export const ModelPairSchema = z.object({
  modelId: z.string().min(1),
  quality: z.enum(QUALITIES).nullable(),
});
export type ModelPair = z.infer<typeof ModelPairSchema>;

/** A pair's identity, for keys and sets. */
export function pairKey(pair: ModelPair): string {
  return `${pair.modelId}#${pair.quality ?? ""}`;
}

/** A pair as people read it: "Nano Banana 3", "GPT Image 2.6 · High". */
export function pairLabel(modelLabel: string, quality: Quality | null): string {
  const q = qualityWord(quality);
  return q === null ? modelLabel : `${modelLabel} · ${q}`;
}

/**
 * The closed model chip's words for a selection:
 * - one pair: the pair ("Nano Banana 3", "GPT Image 2.6 · High");
 * - several pairs, no model twice: "N models";
 * - a model twice or more (several of its qualities): "N variants", N
 *   counting pairs.
 */
export function selectionLabel(
  pairs: readonly ModelPair[],
  modelLabel: (modelId: string) => string,
): string {
  const [first, ...rest] = pairs;
  if (first === undefined) return "No model";
  if (rest.length === 0)
    return pairLabel(modelLabel(first.modelId), first.quality);
  const models = new Set(pairs.map((p) => p.modelId)).size;
  return models === pairs.length
    ? `${pairs.length} models`
    : `${pairs.length} variants`;
}

/** The pairs a model offers, low to high: its qualities, or itself alone. */
export function pairsOfModel(model: ImageModel): ModelPair[] {
  const qualities = modelQualities(model);
  return qualities.length === 0
    ? [{ modelId: model.id, quality: null }]
    : qualities.map((quality) => ({ modelId: model.id, quality }));
}

/** How many categorical colours a pair may wear (`--categorical-1…10`). */
export const PAIR_COLOURS = 10;

/**
 * A pair's colour, 1…{@link PAIR_COLOURS}: its place in its comparison (the
 * selection's order, which is the requests' `comparisonIndex`), so the
 * menu's chip, a feed lane, a grid tile and a canvas column agree and no two
 * pairs of one comparison share a dot — a comparison holds at most
 * `MAX_COMPARISON_VARIANTS` (8) pairs, fewer than the colours.
 */
export function pairColour(index: number): number {
  return (index % PAIR_COLOURS) + 1;
}

/** A model of the catalog, with the provider that bills it. */
export interface CatalogModel {
  model: ImageModel;
  provider: ImageProviderEntry;
}

/** The model `modelId` names and its provider, or `null` when the catalog lists none. */
export function findCatalogModel(
  catalog: ImageModelCatalog,
  modelId: string,
): CatalogModel | null {
  for (const provider of catalog.providers) {
    const model = provider.models.find((m) => m.id === modelId);
    if (model !== undefined) return { model, provider };
  }
  return null;
}

/** "by <maker>" for a model its provider does not make itself, else `null`. */
export function madeBy({ model, provider }: CatalogModel): string | null {
  return model.family === provider.maker ? null : model.family;
}

/**
 * Whether another provider of the catalog sells a model under the same label
 * (Nano Banana 3 direct and through a marketplace) — then a picture of it
 * names its account too, so the two read apart.
 */
export function labelIsShared(
  catalog: ImageModelCatalog,
  { model }: CatalogModel,
): boolean {
  return (
    catalog.providers
      .flatMap((p) => p.models)
      .filter((m) => m.label === model.label).length > 1
  );
}
