import { useState } from "react";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { ImageViewer, type ViewerImage } from "../../web";

/** How many images: enough rows for the grid to scroll at any tile size. */
const COUNT = 60;

/** A flat generated picture, its hue from its place, as a data: URI. */
function art(i: number): ViewerImage {
  const hue = (i * 37) % 360;
  const width = i % 3 === 0 ? 900 : 1200;
  const height = i % 3 === 0 ? 1200 : 800;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="hsl(${hue} 60% 55%)"/><circle cx="${width / 2}" cy="${height / 2}" r="${Math.min(width, height) / 4}" fill="hsl(${(hue + 180) % 360} 70% 80%)"/></svg>`;
  return {
    src: `data:image/svg+xml,${encodeURIComponent(svg)}`,
    name: `image-${i + 1}.svg`,
    width,
    height,
  };
}

const IMAGES: readonly ViewerImage[] = Array.from({ length: COUNT }, (_, i) =>
  art(i),
);

/**
 * The viewer open on many images, for its grid (the top bar's "Grid of every
 * image"): a scrolling grid whose tile size ⌘-scroll, a pinch, `+` / `−` and
 * the slider change around the tile under the pointer (else the selected
 * one). Closing it leaves a button to open it again.
 */
export default function GridExhibit() {
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(true);
  if (!open)
    return <Button onClick={() => setOpen(true)}>Open the viewer</Button>;
  return (
    <ImageViewer
      images={IMAGES}
      index={index}
      onIndexChange={setIndex}
      onClose={() => setOpen(false)}
    />
  );
}
