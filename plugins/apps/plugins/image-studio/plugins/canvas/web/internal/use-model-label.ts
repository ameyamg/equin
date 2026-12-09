import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import { imageModelCatalog } from "@plugins/media/plugins/image-gen/plugins/providers/core";

/**
 * A model id as people read it: its catalog label ("Nano Banana 3"), or the
 * id itself while the catalog loads, failed, or no longer lists it (a
 * provider removed since the image was made).
 */
export function useModelLabel(modelId: string): string {
  const catalog = useLive(imageModelCatalog);
  return foldResource(catalog, {
    loading: () => modelId,
    error: () => modelId,
    ready: (c) =>
      c.providers.flatMap((p) => p.models).find((m) => m.id === modelId)
        ?.label ?? modelId,
  });
}
