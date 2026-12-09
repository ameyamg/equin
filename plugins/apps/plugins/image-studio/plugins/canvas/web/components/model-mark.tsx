import type { ReactNode } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  imageModelCatalog,
  type Quality,
} from "@plugins/media/plugins/image-gen/plugins/providers/core";
import { findCatalogModel, pairLabel } from "../internal/pairs";
import "./model-mark.css";

/**
 * A model at a glance — its catalog mark, an emoji and a short word ("🍌 3",
 * "🍌 Pro", "🖌️ 2.6") — for where its name does not fit (a gallery tile's
 * corner): a dark frosted chip, straight on a picture. Its full name, quality and account are its tooltip and
 * accessible name. Nothing while the catalog loads; "?" for a model the
 * catalog does not list (a provider removed since the image was made) or a
 * catalog that failed, its id in the tooltip.
 */
export function ModelMark({
  modelId,
  quality,
}: {
  modelId: string;
  quality: Quality | null;
}): ReactNode {
  const catalog = useLive(imageModelCatalog);
  return foldResource(catalog, {
    loading: () => null,
    error: () => <Mark emoji="?" short={null} name={modelId} />,
    ready: (c) => {
      const found = findCatalogModel(c, modelId);
      if (found === null) return <Mark emoji="?" short={null} name={modelId} />;
      const { model, provider } = found;
      return (
        <Mark
          emoji={model.mark.emoji}
          short={model.mark.short}
          name={`${pairLabel(model.label, quality)} · ${provider.label}`}
        />
      );
    },
  });
}

function Mark({
  emoji,
  short,
  name,
}: {
  emoji: string;
  short: string | null;
  name: string;
}): ReactNode {
  return (
    <span className="studio-model-mark" title={name} aria-label={name}>
      <span aria-hidden>{emoji}</span>
      {short === null ? null : <span aria-hidden>{short}</span>}
    </span>
  );
}
