import type { GalleryOpenControl } from "@plugins/primitives/plugins/overlay/plugins/image-viewer/web";
import type { SetParamsOptions } from "@plugins/primitives/plugins/pane/web";

/**
 * The Studio viewer's open image as a pane param (`;open=img-…`), so an open
 * image is a link and survives a reload: opening and closing are history
 * entries (Back closes the viewer), a ← / → step rewrites the current one.
 * `write` sets the pane's `open` param (`undefined` drops it).
 */
export function viewerParam(
  open: string | undefined,
  write: (open: string | undefined, opts: SetParamsOptions) => void,
): GalleryOpenControl {
  return {
    openKey: open ?? null,
    onOpenKeyChange: (key, kind) =>
      write(key ?? undefined, { replace: kind === "step" }),
  };
}
