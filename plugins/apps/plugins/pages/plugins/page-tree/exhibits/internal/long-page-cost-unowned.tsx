import type { ReactNode } from "react";
import { LongPage, longPage } from "./long-page";

const CONTENT = longPage(60);

/** `pages/long-page-cost` with its scroller unowned: the baseline. */
export default function LongPageCostUnownedExhibit(): ReactNode {
  return <LongPage own={false} content={CONTENT} />;
}
