import type { ReactNode } from "react";
import { PicturesExhibit, THOUSANDS, pictures } from "./pictures";

const ROWS = pictures(3000, 30, 11);

/** 3,000 pictures: the windowed masonry, for scroll and zoom performance. */
export default function MasonryThousandsExhibit(): ReactNode {
  return <PicturesExhibit rows={ROWS} storageKey={THOUSANDS} />;
}
