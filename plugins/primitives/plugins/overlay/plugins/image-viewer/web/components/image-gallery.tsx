import type { ReactNode } from "react";
import type { ViewerExtensions } from "../internal/extensions";
import { GalleryContext, GalleryStore } from "../internal/gallery-store";
import { ImageViewer } from "./image-viewer";

/**
 * A set of images the viewer steps through with ← / →. Every
 * `ViewerThumbnail` (or `useImageViewerTrigger` element) rendered inside joins
 * it, in the order they appear on the page, and leaves when it unmounts.
 * Renders the viewer while one of them is open.
 *
 * Wrap the content whose images belong together — a conversation transcript,
 * a text editor's pasted images (the text-editor primitive wraps itself) — and
 * nothing else: a composer's not-yet-sent attachments stay out of the
 * transcript's gallery (the nearest gallery wins). Two
 * galleries never share state, so two panes on one conversation step
 * independently.
 */
export function ImageGallery({
  children,
  extensions,
}: {
  children: ReactNode;
  /** Actions and a details panel for the viewer this gallery opens. */
  extensions?: ViewerExtensions;
}) {
  return (
    <GalleryStore.Provider>
      <GalleryScope extensions={extensions}>{children}</GalleryScope>
    </GalleryStore.Provider>
  );
}

function GalleryScope({
  children,
  extensions,
}: {
  children: ReactNode;
  extensions: ViewerExtensions | undefined;
}) {
  const store = GalleryStore.useStoreApi();
  return (
    <GalleryContext value={store}>
      {children}
      <GalleryViewer extensions={extensions} />
    </GalleryContext>
  );
}

function GalleryViewer({
  extensions,
}: {
  extensions: ViewerExtensions | undefined;
}) {
  const store = GalleryStore.useStoreApi();
  const { members, order, openKey } = GalleryStore.useStore();
  const index = openKey === null ? -1 : order.indexOf(openKey);
  // Closed — or the open image's thumbnail has gone from the page, taking
  // the image with it.
  if (index < 0) return null;
  return (
    <ImageViewer
      images={order.map((key) => members.get(key)!.image)}
      index={index}
      onIndexChange={(i) =>
        store.setState((s) => ({ ...s, openKey: s.order[i] ?? s.openKey }))
      }
      onClose={() => store.setState((s) => ({ ...s, openKey: null }))}
      originOf={(i) => members.get(order[i] ?? "")?.element ?? null}
      extensions={extensions}
    />
  );
}
