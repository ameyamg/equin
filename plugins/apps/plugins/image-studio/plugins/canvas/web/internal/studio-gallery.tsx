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
  type ViewerExtensions,
} from "@plugins/primitives/plugins/overlay/plugins/image-viewer/web";
import type { GeneratedImageRow } from "./types";
import { useRemix } from "./use-remix";
import { useTrashImage } from "./use-trash-image";
import { canvasPane } from "../panes";
import { ImageDetails } from "../components/image-details";

const iterateIcon = symbol("forum");
const remixIcon = symbol("shuffle");
const trashIcon = symbol("delete");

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
 * prompt, model and settings as a new request), Move to trash (undoable)
 * and the Info panel (prompt,
 * conversation, settings, lineage).
 */
export function StudioGallery({ children }: { children: ReactNode }) {
  const [registry] = useState(() => new ImageRegistry());
  const openPane = useOpenPane();
  const remix = useRemix();
  const trash = useTrashImage();
  const extensions = useMemo(
    (): ViewerExtensions => ({
      actions: ({ image }) => {
        const row =
          image.key === undefined ? undefined : registry.get(image.key);
        if (row === undefined) return [];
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
            run: () => remix(row),
          },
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
    [registry, openPane, remix, trash],
  );
  return (
    <RegistryContext.Provider value={registry}>
      <ImageGallery extensions={extensions}>{children}</ImageGallery>
    </RegistryContext.Provider>
  );
}
