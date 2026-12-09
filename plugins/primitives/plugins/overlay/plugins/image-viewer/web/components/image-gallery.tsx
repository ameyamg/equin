import { useMemo, type ReactNode } from "react";
import { useEventCallback } from "@plugins/primitives/plugins/latest-ref/web";
import type { ViewerExtensions } from "../internal/extensions";
import {
  GalleryContext,
  GalleryStore,
  type GalleryHandle,
  type GalleryState,
} from "../internal/gallery-store";
import { ImageViewer } from "./image-viewer";

/**
 * Which image a controlled gallery shows, held by its caller (a URL param, so
 * an open image survives a reload and can be shared): the open image's
 * `ViewerImage.key`, or `null` for closed. Every open, step and close goes
 * through `onOpenKeyChange`; the viewer shows `openKey` once an image with
 * that key has joined the gallery (on a reload, once its thumbnail mounts).
 */
export interface GalleryOpenControl {
  readonly openKey: string | null;
  /** `null`: closed. The step `kind` lets a caller keep ← / → out of Back
   *  (an `"open"` / `"close"` is a history entry, a `"step"` a rewrite). */
  onOpenKeyChange(key: string | null, kind: "open" | "step" | "close"): void;
}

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
 *
 * `open` makes it controlled: the caller holds which image is open, by its
 * `ViewerImage.key` (every image of a controlled gallery must carry one).
 */
export function ImageGallery({
  children,
  extensions,
  open,
}: {
  children: ReactNode;
  /** Actions and a details panel for the viewer this gallery opens. */
  extensions?: ViewerExtensions;
  /** Omitted: the gallery holds what is open itself. */
  open?: GalleryOpenControl;
}) {
  return (
    <GalleryStore.Provider>
      <GalleryScope extensions={extensions} control={open}>
        {children}
      </GalleryScope>
    </GalleryStore.Provider>
  );
}

/** The caller's key of a member, required by a controlled gallery. */
function callerKeyOf(state: GalleryState, memberKey: string): string {
  const key = state.members.get(memberKey)?.image.key;
  if (key === undefined) {
    throw new Error(
      "A controlled <ImageGallery> opens its images by their `key`: give every ViewerImage inside it one",
    );
  }
  return key;
}

function GalleryScope({
  children,
  extensions,
  control,
}: {
  children: ReactNode;
  extensions: ViewerExtensions | undefined;
  control: GalleryOpenControl | undefined;
}) {
  const store = GalleryStore.useStoreApi();
  const open = useEventCallback((memberKey: string | null) => {
    if (control === undefined) {
      store.setState((s) => ({ ...s, openKey: memberKey }));
      return;
    }
    if (memberKey === null) {
      control.onOpenKeyChange(null, "close");
      return;
    }
    control.onOpenKeyChange(
      callerKeyOf(store.getState(), memberKey),
      control.openKey === null ? "open" : "step",
    );
  });
  const handle = useMemo((): GalleryHandle => ({ store, open }), [store, open]);
  return (
    <GalleryContext value={handle}>
      {children}
      <GalleryViewer
        extensions={extensions}
        handle={handle}
        controlledKey={control === undefined ? undefined : control.openKey}
      />
    </GalleryContext>
  );
}

function GalleryViewer({
  extensions,
  handle,
  controlledKey,
}: {
  extensions: ViewerExtensions | undefined;
  handle: GalleryHandle;
  /** `undefined`: uncontrolled — the store's `openKey` says what is open. */
  controlledKey: string | null | undefined;
}) {
  const { members, order, openKey } = GalleryStore.useStore();
  const openMember =
    controlledKey === undefined
      ? openKey
      : controlledKey === null
        ? null
        : (order.find((k) => members.get(k)?.image.key === controlledKey) ??
          null);
  const index = openMember === null ? -1 : order.indexOf(openMember);
  // Closed — or the open image's thumbnail is not on the page (gone, or not
  // mounted yet), taking the image with it.
  if (index < 0) return null;
  return (
    <ImageViewer
      images={order.map((key) => members.get(key)!.image)}
      index={index}
      onIndexChange={(i) => {
        const next = order[i];
        if (next !== undefined) handle.open(next);
      }}
      onClose={() => handle.open(null)}
      originOf={(i) => members.get(order[i] ?? "")?.element ?? null}
      extensions={extensions}
    />
  );
}
