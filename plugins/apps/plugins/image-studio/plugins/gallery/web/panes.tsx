import { Pane, defineRoute } from "@plugins/primitives/plugins/pane/web";
import { imageStudioApp } from "@plugins/apps/plugins/image-studio/plugins/shell/core";
import { GalleryScreen } from "./components/gallery-screen";

/** The gallery: bare `/images`, the app's index pane. */
export const galleryPane = Pane.define({
  title: "Image Studio",
  route: defineRoute({ id: "image-studio-gallery", segment: "" }),
  app: imageStudioApp,
  appIndex: true,
  component: GalleryPaneBody,
});

function GalleryPaneBody() {
  return <GalleryScreen pane={galleryPane} />;
}
