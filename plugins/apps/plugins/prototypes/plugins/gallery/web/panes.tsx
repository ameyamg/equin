import { Pane, PaneChrome } from "@plugins/primitives/plugins/pane/web";
import {
  prototypesApp,
  prototypesGalleryColumnRoute,
  prototypesGalleryRoute,
} from "@plugins/apps/plugins/prototypes/plugins/shell/core";
import { CanvasGround } from "@plugins/apps/plugins/prototypes/plugins/canvas/web";
import { PrototypeGallery } from "./components/prototype-gallery";

/** The gallery root pane: bare `/prototypes`. */
export const prototypesGalleryPane = Pane.define({
  title: "Prototypes",
  route: prototypesGalleryRoute,
  app: prototypesApp,
  appIndex: true,
  component: PrototypesGalleryBody,
});

/**
 * The gallery lies on the viewer's own ground (the canvas grid), so a card and
 * the frame it opens sit on the same surface. The ground stays put while the
 * cards scroll over it. The DataView toolbar and the cards share one
 * pane-relative edge: the theme's `contentInset` for the app's `fill` panes
 * (the gallery mock's `--inset`). The pane header's title stays on the pane
 * edge.
 */
function PrototypesGalleryBody() {
  return (
    <PaneChrome
      pane={prototypesGalleryPane}
      ground={<CanvasGround />}
      layout="fill"
      ownScroll
    >
      <PrototypeGallery />
    </PaneChrome>
  );
}

/**
 * The same gallery as a Miller column beside another surface — the app's
 * navigator column, which ⌥-clicking Prototypes in an app launcher opens next to
 * what is on screen (a conversation, a page). A pane of its
 * own because the gallery root is the app's index pane: it has no URL part of
 * its own, so as a column the URL would not name it (gone on reload). Its own
 * segment (`prototypes`) makes the column addressable; a card's canvas takes
 * the column over (`opensInPlace`), as it replaces the root.
 */
export const prototypesGalleryColumnPane = Pane.define({
  title: "Prototypes",
  route: prototypesGalleryColumnRoute,
  app: prototypesApp,
  component: PrototypesGalleryColumnBody,
  // A navigator column: a card's canvas takes this column, as it replaces the
  // gallery root in the app itself, rather than stacking a third column.
  opensInPlace: true,
});

function PrototypesGalleryColumnBody() {
  return (
    <PaneChrome
      pane={prototypesGalleryColumnPane}
      ground={<CanvasGround />}
      layout="fill"
      ownScroll
    >
      <PrototypeGallery />
    </PaneChrome>
  );
}
