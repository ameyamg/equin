import type { ReactNode } from "react";
import { DataViewSwitcher } from "@plugins/primitives/plugins/data-view/web";
import { PaneChrome } from "@plugins/primitives/plugins/pane/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { useLive } from "@plugins/network/plugins/live/web";
import {
  ResourceErrorInline,
  foldResource,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  generatedImages,
  trashedImages,
} from "@plugins/media/plugins/image-gen/plugins/images/core";
import { StudioGallery } from "@plugins/apps/plugins/image-studio/plugins/canvas/web";
import type { GalleryOpenControl } from "@plugins/primitives/plugins/overlay/plugins/image-viewer/web";
import { GallerySources } from "../slots";
import { useModelAccess } from "../internal/model-access";
import { PromptDraftProvider } from "../internal/prompt-draft";
import { GALLERY_VIEW } from "./gallery-sources";
import { ModeToggle } from "./mode-toggle";
import { PromptBar } from "./prompt-bar";
import { ConnectScreen } from "./connect-screen";
import "./gallery.css";

/** The gallery pane, as `PaneChrome` takes it. */
export type GalleryPane = Parameters<typeof PaneChrome>[0]["pane"];

/**
 * The gallery pane: every generated image as one live DataView (All / Mine /
 * From agents, each in its own Grid or Feed), the prompt bar floating over
 * its foot in the pane's overlay layer. Until an image model is connected,
 * the connect screen in its place.
 */
export function GalleryScreen({
  pane,
  viewer,
}: {
  pane: GalleryPane;
  /** The image open in the viewer, held in the pane's `;open`. */
  viewer: GalleryOpenControl;
}): ReactNode {
  const read = useModelAccess();
  const sourceCounts = useSourceCounts();
  if (
    read.status === "loading" ||
    read.status === "error" ||
    read.status === "unavailable"
  ) {
    return (
      <PaneChrome pane={pane} layout="fill">
        {read.status === "loading" ? (
          <Loading variant="spinner" />
        ) : read.status === "error" ? (
          <ResourceErrorInline
            variant="block"
            subject="the image models"
            error={read.error}
            refetch={read.refetch}
          />
        ) : (
          <Center className="h-full">
            <Text variant="body" tone="muted">
              {read.message}
            </Text>
          </Center>
        )}
      </PaneChrome>
    );
  }
  const access = read.data;
  const open = access.anyConnected;
  return (
    <PromptDraftProvider>
      <StudioGallery open={viewer}>
        <PaneChrome
          pane={pane}
          layout="fill"
          overlay={
            open ? (
              <div className="studio-gallery-dock">
                <PromptBar access={access} />
              </div>
            ) : undefined
          }
        >
          {open ? (
            <DataViewSwitcher
              storageKey={GALLERY_VIEW}
              sources={GallerySources}
              hostProps={{}}
              defaultView="all"
              searchPlaceholder="Search prompts…"
              sourceCounts={sourceCounts}
              actions={<ModeToggle />}
            />
          ) : (
            <ConnectScreen access={access} />
          )}
        </PaneChrome>
      </StudioGallery>
    </PromptDraftProvider>
  );
}

/** How many images each source holds: one server grouping of `origin`, and the trash's count. */
function useSourceCounts(): (sourceId: string) => number | undefined {
  const byOrigin = useLive(generatedImages, { groupBy: "origin" });
  const trashed = useLive(trashedImages, { count: true });
  const counts = foldResource(byOrigin, {
    loading: () => null,
    error: () => null,
    ready: (groups) => new Map(groups.map((g) => [g.value, g.count])),
  });
  const trashCount = foldResource(trashed, {
    loading: () => undefined,
    error: () => undefined,
    ready: (n) => n,
  });
  return (sourceId) => {
    if (sourceId === "trash") return trashCount;
    if (counts === null) return undefined;
    if (sourceId === "mine") return counts.get("studio") ?? 0;
    if (sourceId === "agents") return counts.get("agent") ?? 0;
    if (sourceId === "all")
      return [...counts.values()].reduce((n, c) => n + c, 0);
    return undefined;
  };
}
