import { serveValue } from "@plugins/network/plugins/live/server";
import { internetOutages, type InternetOutage } from "../../core";

/** The monitor's outages as last published: what the value serves. */
let current: readonly InternetOutage[] = [];

export const internetOutagesServed = serveValue(internetOutages, {
  source: "external",
  changes: "notified",
  loader: () => ({ outages: [...current] }),
});

/** The monitor's outages changed: keep them and push. */
export function publishOutages(outages: readonly InternetOutage[]): void {
  current = outages;
  internetOutagesServed.notify();
}
