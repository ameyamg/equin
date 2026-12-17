import type { ReactNode } from "react";
import { LongPage, longPage } from "./long-page";

/** Sixty sections: about 700 blocks, the size of a long working page. */
const CONTENT = longPage(60);

/**
 * The typing-cost pair: one long page in memory, its scroller owned
 * (`pages/long-page-cost`) or not (`pages/long-page-cost-unowned`).
 * Measured by `apps/pages/page-tree/e2e/typing-cost.ts`.
 */
export default function LongPageCostExhibit(): ReactNode {
  return <LongPage own content={CONTENT} />;
}
