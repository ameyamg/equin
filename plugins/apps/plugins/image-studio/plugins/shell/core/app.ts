import { defineApp } from "@plugins/primitives/plugins/pane/core";
import { symbol } from "@plugins/ui/plugins/icons/core";

/**
 * Image Studio: every generated image (yours and the agents') as a gallery, a
 * prompt bar that generates directly, and a canvas that iterates on a request
 * with its own agent thread. Dark by default, as its mockup
 * (`proto-1794402256-h6epb3`).
 */
export const imageStudioApp = defineApp({
  id: "image-studio",
  name: "Image Studio",
  basePath: "/images",
  icon: symbol("imagesmode"),
  category: ["Leisure", "Creative"],
  colorMode: "dark",
});
