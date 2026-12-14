import { expect, test } from "bun:test";
import { mapsUsageConfig } from "../../core";
import { usageRows } from "./usage-rows";

const usage = {
  month: "2026-10",
  resetsAt: "2026-11-01T07:00:00.000Z",
  calls: {
    "text-search-enterprise": 950,
    "text-search-pro": 4000,
  },
};

test("each budgeted SKU's state; the free IDs-only SKUs have no row", () => {
  const rows = usageRows(usage, mapsUsageConfig.defaults);
  const bySku = new Map(rows.map((r) => [r.sku, r]));
  expect(bySku.get("text-search-enterprise")?.state).toBe("spent");
  expect(bySku.get("text-search-pro")?.state).toBe("near");
  expect(bySku.get("autocomplete")).toMatchObject({ calls: 0, state: "ok" });
  const skus: readonly string[] = rows.map((r) => r.sku);
  expect(skus).not.toContain("place-details-ids");
  expect(skus).not.toContain("text-search-ids");
  expect(bySku.get("autocomplete")?.label).toBe("Autocomplete requests");
});
