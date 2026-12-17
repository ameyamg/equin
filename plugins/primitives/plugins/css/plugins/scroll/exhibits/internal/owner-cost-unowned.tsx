import type { ReactNode } from "react";
import { OwnerCost } from "./owner-cost";

/** `scroll/owner-cost`, not owned: the baseline the cost is measured against. */
export default function UnownedCost(): ReactNode {
  return <OwnerCost own={false} />;
}
