import { Pane, defineRoute } from "@plugins/primitives/plugins/pane/web";
import { imageStudioApp } from "@plugins/apps/plugins/image-studio/plugins/shell/core";
import { viewerParam } from "@plugins/apps/plugins/image-studio/plugins/canvas/web";
import { GalleryScreen } from "./components/gallery-screen";

/** The gallery: bare `/images`, the app's index pane (`;open` the image open
 *  in the viewer, `/images;open=img-…`). */
export const galleryPane = Pane.define({
  title: "Image Studio",
  route: defineRoute({ id: "image-studio-gallery", segment: ";open" }),
  app: imageStudioApp,
  appIndex: true,
  component: GalleryPaneBody,
});

function GalleryPaneBody() {
  const { open } = galleryPane.useParams();
  const setParams = galleryPane.useSetParams();
  const viewer = viewerParam(open, (next, opts) =>
    setParams({ open: next }, opts),
  );
  return <GalleryScreen pane={galleryPane} viewer={viewer} />;
}
