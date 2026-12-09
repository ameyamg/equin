import {
  QUALITIES,
  defaultSettings,
  estimateCostUsd,
  fitSettings,
  modelQualities,
  type GenerationSettings,
  type ImageModel,
  type Quality,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import {
  MAX_COMPARISON_VARIANTS,
  MAX_IMAGES_PER_REQUEST,
} from "@plugins/media/plugins/image-gen/plugins/images/core";
import {
  pairKey,
  type ModelPair,
} from "@plugins/apps/plugins/image-studio/plugins/canvas/web";

/**
 * The prompt bar's selection, as the model menu edits it: the pairs a send
 * makes, and the qualities each quality model has ticked — kept while the
 * model is not picked, so its row's price and a click on its row both mean
 * exactly those qualities. A model with qualities always has at least one.
 */
export interface MenuState {
  pairs: readonly ModelPair[];
  qualities: Readonly<Record<string, readonly Quality[]>>;
}

/** The default quality a model's menu row starts with: the one `defaultSettings` picks. */
function defaultQuality(model: ImageModel): Quality | null {
  return defaultSettings(model).quality;
}

/**
 * A stored selection as the offered models can make it: pairs whose model
 * is offered at a quality it offers, each once, at most
 * {@link MAX_COMPARISON_VARIANTS}; none left — the default model at its
 * default quality (none when no model is offered).
 */
export function fitPairs(
  pairs: readonly ModelPair[],
  offered: readonly ImageModel[],
  defaultModel: ImageModel | null,
): ModelPair[] {
  const seen = new Set<string>();
  const kept: ModelPair[] = [];
  for (const pair of pairs) {
    const model = offered.find((m) => m.id === pair.modelId);
    if (model === undefined) continue;
    const qualities = modelQualities(model);
    const fits =
      qualities.length === 0
        ? pair.quality === null
        : pair.quality !== null && qualities.includes(pair.quality);
    if (!fits || seen.has(pairKey(pair))) continue;
    seen.add(pairKey(pair));
    kept.push(pair);
    if (kept.length === MAX_COMPARISON_VARIANTS) break;
  }
  if (kept.length > 0 || defaultModel === null) return kept;
  return [{ modelId: defaultModel.id, quality: defaultQuality(defaultModel) }];
}

/** The menu's state for a selection: each quality model's ticked qualities — its picked ones, else its default. */
export function menuStateOf(
  pairs: readonly ModelPair[],
  offered: readonly ImageModel[],
): MenuState {
  const qualities: Record<string, Quality[]> = {};
  for (const model of offered) {
    if (modelQualities(model).length === 0) continue;
    const mine = pairs.flatMap((p) =>
      p.modelId === model.id && p.quality !== null ? [p.quality] : [],
    );
    const fallback = defaultQuality(model);
    qualities[model.id] =
      mine.length > 0 ? mine : fallback === null ? [] : [fallback];
  }
  return { pairs, qualities };
}

/** The picked models, in the order first picked. */
export function pickedModels(pairs: readonly ModelPair[]): string[] {
  return [...new Set(pairs.map((p) => p.modelId))];
}

/** The pairs of `modelIds`, each quality model at its ticked qualities (low to high). */
function build(
  modelIds: readonly string[],
  qualities: MenuState["qualities"],
): ModelPair[] {
  return modelIds.flatMap((modelId): ModelPair[] => {
    const ticked = qualities[modelId];
    return ticked === undefined
      ? [{ modelId, quality: null }]
      : QUALITIES.filter((q) => ticked.includes(q)).map((quality) => ({
          modelId,
          quality,
        }));
  });
}

/** `next` unless it holds no pair or more than a send may compare — then `state` stays. */
function within(state: MenuState, next: MenuState): MenuState {
  return next.pairs.length === 0 || next.pairs.length > MAX_COMPARISON_VARIANTS
    ? state
    : next;
}

/** A click on a model's row: that model alone, at its ticked qualities. */
export function pickOnly(state: MenuState, modelId: string): MenuState {
  return within(state, {
    ...state,
    pairs: build([modelId], state.qualities),
  });
}

/** A model's box: adds it to the comparison, or takes it out (never the last one). */
export function toggleModel(state: MenuState, modelId: string): MenuState {
  const picked = pickedModels(state.pairs);
  const next = picked.includes(modelId)
    ? picked.filter((m) => m !== modelId)
    : [...picked, modelId];
  return within(state, { ...state, pairs: build(next, state.qualities) });
}

/**
 * A quality's box: ticks or unticks it (a model keeps at least one), and
 * picks its model — what is ticked is what runs.
 */
export function toggleQuality(
  state: MenuState,
  modelId: string,
  quality: Quality,
): MenuState {
  const ticked = state.qualities[modelId] ?? [];
  const nextTicked = ticked.includes(quality)
    ? ticked.filter((q) => q !== quality)
    : [...ticked, quality];
  if (nextTicked.length === 0) return state;
  const qualities = { ...state.qualities, [modelId]: nextTicked };
  const picked = pickedModels(state.pairs);
  const models = picked.includes(modelId) ? picked : [...picked, modelId];
  return within(state, { qualities, pairs: build(models, qualities) });
}

/** A click on a quality's row: that model alone, at that quality alone. */
export function pickOnlyQuality(
  state: MenuState,
  modelId: string,
  quality: Quality,
): MenuState {
  const qualities = { ...state.qualities, [modelId]: [quality] };
  return within(state, { qualities, pairs: build([modelId], qualities) });
}

/** The settings shared by every pair of a send. */
export interface SharedSettings {
  size: GenerationSettings["size"];
  /** Images per pair. */
  count: number;
  transparent: boolean;
}

/** One pair's settings: the shared ones at its quality, fitted to its model. */
export function pairSettings(
  model: ImageModel,
  pair: ModelPair,
  shared: SharedSettings,
): GenerationSettings {
  return fitSettings(model, {
    size: shared.size,
    quality: pair.quality,
    count: shared.count,
    transparent: shared.transparent,
  });
}

/** The most images per pair every picked model can make. */
export function maxCountOf(models: readonly ImageModel[]): number {
  return Math.min(MAX_IMAGES_PER_REQUEST, ...models.map((m) => m.maxCount));
}

/** One image of a pair at `size`: what it costs, `null` when the model cannot take it. */
export function pairUsd(
  model: ImageModel,
  pair: ModelPair,
  size: GenerationSettings["size"],
): number | null {
  const estimate = estimateCostUsd(model, {
    size,
    quality: pair.quality,
    count: 1,
    transparent: false,
  });
  return estimate.ok ? estimate.usd : null;
}
