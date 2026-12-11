import type { HealthStatus } from "@plugins/shell/plugins/health-report/web";
import { useBillingItems } from "../components/billing-view";
import { STATUS_LABEL, summarize, worstStatus } from "./present";

/**
 * The health report's Billing row: the worst meter's status — critical at a
 * limit, attention near one or while a manual value is missing — so trouble
 * shows without opening Debug.
 */
export function useBillingHealth(): HealthStatus {
  const { result, items, now } = useBillingItems();
  if (result.status === "loading") return { state: "unknown" };
  if (result.status === "error")
    return {
      state: "attention",
      summary: `The meters failed to load: ${result.error.message}`,
    };
  if (items.length === 0) return { state: "absent" };
  const worst = worstStatus(items);
  if (worst === "ok") {
    const held = items.filter((i) => i.status !== "off").length;
    return {
      state: "ok",
      summary: `${held} meters within their limits`,
    };
  }
  const names = summarize(items, now)
    .attention.filter((i) => i.status === worst)
    .map((i) => i.row.label);
  return {
    state: worst === "limit" ? "critical" : "attention",
    summary: `${STATUS_LABEL[worst]}: ${names.join(", ")}`,
  };
}
