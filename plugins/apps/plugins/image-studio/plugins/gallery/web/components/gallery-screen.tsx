import type { ReactNode } from "react";
import { DataViewSwitcher } from "@plugins/primitives/plugins/data-view/web";
import { PaneChrome } from "@plugins/primitives/plugins/pane/web";
import { StudioGallery } from "@plugins/apps/plugins/image-studio/plugins/canvas/web";
import type { GalleryOpenControl } from "@plugins/primitives/plugins/overlay/plugins/image-viewer/web";
import { GallerySources } from "../slots";
import { PromptDraftProvider } from "../internal/prompt-draft";
import { GALLERY_VIEW } from "./gallery-sources";
import { GalleryDock } from "./gallery-dock";
import { ModeToggle } from "./mode-toggle";
import "./gallery.css";

/** The gallery pane, as `PaneChrome` takes it. */
export type GalleryPane = Parameters<typeof PaneChrome>[0]["pane"];

/**
 * The gallery pane: every generated image as one live DataView (All / Mine /
 * From agents / Trash — filters over one source, each with its live count —
 * each in its own Grid or Feed), whatever can make images or not: the images
 * are read on their own. Only the dock floating over its foot (in the pane's
 * overlay layer) depends on generation access — the prompt bar, or a pill
 * saying why not ({@link GalleryDock}).
 */
export function GalleryScreen({
  pane,
  viewer,
}: {
  pane: GalleryPane;
  /** The image open in the viewer, held in the pane's `;open`. */
  viewer: GalleryOpenControl;
}): ReactNode {
  return (
    <PromptDraftProvider>
      <StudioGallery open={viewer}>
        <PaneChrome
          pane={pane}
          layout="fill"
          ownScroll
          overlay={
            <div className="studio-gallery-dock">
              <GalleryDock />
            </div>
          }
        >
          <DataViewSwitcher
            storageKey={GALLERY_VIEW}
            sources={GallerySources}
            hostProps={{}}
            defaultView="all"
            searchPlaceholder="Search prompts…"
            viewCounts
            actions={<ModeToggle />}
          />
        </PaneChrome>
      </StudioGallery>
    </PromptDraftProvider>
  );
}
