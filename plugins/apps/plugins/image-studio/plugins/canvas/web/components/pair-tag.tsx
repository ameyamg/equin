import type { ReactNode } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import {
  imageModelCatalog,
  type ImageModelCatalog,
  type Quality,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import {
  findCatalogModel,
  labelIsShared,
  madeBy,
  pairColour,
  pairLabel,
  type ModelPair,
} from "../internal/pairs";
import "./pair-tag.css";

/**
 * A pair's colour dot: its place in its comparison (`index`, the
 * selection's order — `pairColour`), the same in every view of it.
 */
export function PairSwatch({ index }: { index: number }): ReactNode {
  return (
    <span
      aria-hidden
      className={cn("studio-pair-swatch", `studio-pair-c${pairColour(index)}`)}
    />
  );
}

/** A pair as the catalog names it: its label, its account. */
export interface PairNames {
  /** "GPT Image 2.6 · High"; the model id while the catalog does not list it. */
  label: string;
  /** The account that bills it ("Runware"), `null` when the catalog does not list it. */
  account: string | null;
  /** Its maker ("Google") when its account does not make it, else `null`. */
  maker: string | null;
  /** Whether another account sells a model of the same label. */
  shared: boolean;
}

/** What the catalog says about `pair` — the model id alone when it lists none. */
export function pairNames(
  catalog: ImageModelCatalog | null,
  pair: ModelPair,
): PairNames {
  const found =
    catalog === null ? null : findCatalogModel(catalog, pair.modelId);
  if (catalog === null || found === null) {
    return {
      label: pairLabel(pair.modelId, pair.quality),
      account: null,
      maker: null,
      shared: false,
    };
  }
  return {
    label: pairLabel(found.model.label, pair.quality),
    account: found.provider.label,
    maker: madeBy(found),
    shared: labelIsShared(catalog, found),
  };
}

/** {@link pairNames} over the live catalog (the model id while it loads or failed). */
export function usePairNames(
  modelId: string,
  quality: Quality | null,
): PairNames {
  const catalog = useLive(imageModelCatalog);
  const ready = foldResource(catalog, {
    loading: () => null,
    error: () => null,
    ready: (c) => c,
  });
  return pairNames(ready, { modelId, quality });
}

/**
 * A comparison picture's (model, quality) pair, on its bottom-left corner:
 * its dot and label, and its account when another account sells the same
 * model. Hidden while the picture is hovered (its actions show).
 */
export function PairTag({
  modelId,
  quality,
  index,
}: {
  modelId: string;
  quality: Quality | null;
  /** Its place in its comparison: its dot's colour. */
  index: number;
}): ReactNode {
  const names = usePairNames(modelId, quality);
  return (
    <span className="studio-pair-tag">
      <PairSwatch index={index} />
      {names.label}
      {names.shared && names.account !== null ? (
        <span className="studio-pair-tag-account">{names.account}</span>
      ) : null}
    </span>
  );
}
