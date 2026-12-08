import type { ReactNode } from "react";
import { PICTURES, PicturesExhibit, pictures } from "./pictures";

const ROWS = pictures(160, 5, 7);

/** 160 pictures over five days: every zoom stage, and grouped by day. */
export default function MasonryPicturesExhibit(): ReactNode {
  return <PicturesExhibit rows={ROWS} storageKey={PICTURES} />;
}
