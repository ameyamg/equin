import { useLive } from "@plugins/network/plugins/live/web";
import type { HealthOutages } from "@plugins/shell/plugins/health-report/web";
import { internetOutages } from "../../core";

/**
 * The `internet` cause's outages, read live: not known yet while loading.
 * A read that failed throws: the report draws a crashed cause, which
 * explains nothing.
 */
export function useInternetOutages(): HealthOutages {
  const read = useLive(internetOutages);
  switch (read.status) {
    case "loading":
      return { state: "pending" };
    case "error":
      throw new Error("Couldn't read the internet outages", {
        cause: read.error,
      });
    case "ready":
      return { state: "ready", outages: read.data.outages };
  }
}
