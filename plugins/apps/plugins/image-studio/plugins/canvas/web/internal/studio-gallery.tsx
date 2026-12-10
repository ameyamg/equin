import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { PLAIN_GESTURE } from "@plugins/primitives/plugins/link-gesture/core";
import { useOpenPane } from "@plugins/primitives/plugins/pane/web";
import {
  ImageGallery,
  type GalleryOpenControl,
  type ViewerExtensions,
} from "@plugins/primitives/plugins/overlay/plugins/image-viewer/web";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import type { GeneratedImageRow } from "./types";
import { useRemix } from "./use-remix";
import { useTrashImage } from "./use-trash-image";
import { usePurgeImage, useRestoreImage } from "./use-trashed-image-actions";
import { canvasPane } from "../panes";
import { ImageDetails } from "../components/image-details";

const iterateIcon = symbol("forum");
const remixIcon = symbol("shuffle");
const trashIcon = symbol("delete");
const copyIdIcon = symbol("fingerprint");
const restoreIcon = symbol("restore-from-trash");
const deleteForeverIcon = symbol("delete-forever");

/**
 * The images on screen, by id: what a viewer action reads its record from
 * (the viewer hands back only the key it was given). Every picture that can
 * open the viewer registers its row while mounted, so the viewer — which only
 * ever shows a mounted picture's image — always finds it.
 */
class ImageRegistry {
  private readonly rows = new Map<string, GeneratedImageRow>();
  set(row: GeneratedImageRow): () => void {
    this.rows.set(row.id, row);
    return () => {
      if (this.rows.get(row.id) === row) this.rows.delete(row.id);
    };
  }
  get(id: string): GeneratedImageRow | undefined {
    return this.rows.get(id);
  }
}

const RegistryContext = createContext<ImageRegistry | null>(null);

/** Register `row` as on screen while the caller is mounted. */
export function useRegisterImage(row: GeneratedImageRow): void {
  const registry = useContext(RegistryContext);
  if (registry === null) {
    throw new Error(
      "A Studio picture must be rendered inside <StudioGallery>: its viewer actions read the image from it",
    );
  }
  useEffect(() => registry.set(row), [registry, row]);
}

/**
 * The Studio's image viewer around `children`: every Studio picture inside is
 * one ← / → set, and the viewer carries the image-generation extensions —
 * Iterate (primary: the image's canvas, focused on it), Remix (the same
 * prompt, model and settings as a new request — disabled with why while the
 * Studio cannot generate), Copy id (the `img-…` an
 * agent or a message can name it by), Move to trash (undoable) and the Info
 * panel (prompt, conversation, settings, lineage). A trashed image (opened
 * from a Trash tile) offers Restore (primary), Copy id and Delete
 * permanently instead.
 *
 * `open`: the image open in the viewer, held by the pane (its `;open` param,
 * `viewerParam`), so an open image is a link. Omitted: held by the gallery.
 */
export function StudioGallery({
  children,
  open,
}: {
  children: ReactNode;
  open?: GalleryOpenControl;
}) {
  const [registry] = useState(() => new ImageRegistry());
  const openPane = useOpenPane();
  const remix = useRemix();
  const trash = useTrashImage();
  const restore = useRestoreImage();
  const purge = usePurgeImage();
  const toast = useToast();
  const extensions = useMemo(
    (): ViewerExtensions => ({
      actions: ({ image }) => {
        const row =
          image.key === undefined ? undefined : registry.get(image.key);
        if (row === undefined) return [];
        const copyId = {
          id: "copy-id",
          label: "Copy id",
          icon: copyIdIcon,
          run: async () => {
            await navigator.clipboard.writeText(row.id);
            toast({
              type: "image-studio.id-copied",
              category: "confirmations",
              title: "Image id copied",
              description: row.id,
            });
          },
        };
        // A trashed image (opened from a Trash tile): it can only come back
        // or go for good — the gallery tile's own two verbs, the same paths.
        if (row.trashed) {
          return [
            {
              id: "restore",
              label: "Restore",
              icon: restoreIcon,
              emphasis: "primary",
              run: async ({ close }: { close: () => void }) => {
                close();
                await restore(row);
              },
            },
            copyId,
            {
              id: "purge",
              label: "Delete permanently",
              icon: deleteForeverIcon,
              run: async ({ close }: { close: () => void }) => {
                close();
                await purge(row);
              },
            },
          ];
        }
        return [
          {
            id: "iterate",
            label: "Iterate",
            icon: iterateIcon,
            emphasis: "primary",
            shortcut: "e",
            run: ({ close }) => {
              close();
              openPane
                .to(
                  canvasPane,
                  { requestId: row.requestId, image: row.id },
                  { mode: "root" },
                )
                .open(PLAIN_GESTURE);
            },
          },
          {
            id: "remix",
            label: "Remix",
            icon: remixIcon,
            shortcut: "r",
            ...(remix.kind === "blocked"
              ? { unavailable: remix.message }
              : { run: () => remix.remix(row) }),
          },
          copyId,
          // A pending image cannot be trashed yet (the server refuses it).
          ...(row.state === "pending"
            ? []
            : [
                {
                  id: "trash",
                  label: "Move to trash",
                  icon: trashIcon,
                  run: async ({ close }: { close: () => void }) => {
                    close();
                    await trash(row);
                  },
                },
              ]),
        ];
      },
      details: {
        label: "Info",
        render: ({ image }) =>
          image.key === undefined ? null : <ImageDetails imageId={image.key} />,
      },
    }),
    [registry, openPane, remix, trash, restore, purge, toast],
  );
  return (
    <RegistryContext.Provider value={registry}>
      <ImageGallery extensions={extensions} open={open}>
        {children}
      </ImageGallery>
    </RegistryContext.Provider>
  );
}
