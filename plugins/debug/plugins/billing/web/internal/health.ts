import type { HealthStatus } from "@plugins/shell/plugins/health-report/web";
import { useBillingItems } from "../components/billing-view";
import { STATUS_LABEL, summarize, worstStatus } from "./present";

/**
 * The health report's Billing row: the worst meter's status — critical at a
 * limit, attention near one, while a manual value is missing or lapsed, or
 * while a live meter's read fails — so trouble shows without opening Debug. A
 * live meter not read yet is not trouble (its first read is queued), nor one
 * equin holds no credential for (not set up: a fact about this checkout).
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
    const fine = items.filter((i) => i.status === "ok").length;
    const pending = items.filter((i) => i.status === "pending").length;
    const notSetUp = items.filter((i) => i.status === "not-set-up").length;
    return {
      state: "ok",
      summary:
        `${fine} meters within their limits` +
        (pending === 0 ? "" : `, ${pending} not read yet`) +
        (notSetUp === 0 ? "" : `, ${notSetUp} not set up`),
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
