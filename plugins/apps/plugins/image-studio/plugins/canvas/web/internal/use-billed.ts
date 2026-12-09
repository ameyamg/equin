import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  imageRequests,
  type ImageComparisonId,
  type ImageRequestId,
} from "@plugins/media/plugins/image-gen/plugins/images/core";
import { formatUsd } from "./format";
import type { ImageRequestRow } from "./types";

/**
 * What requests cost, read from the requests themselves — never summed from
 * their images, whose shares leave out a failed image (and a request failed
 * whole writes none):
 * - `pending` — one is not settled yet (or the read has not answered);
 * - `known` — every one settled: each one's billed figure, or its estimate
 *   when its provider reported none (as the month's spend counts it), then
 *   `estimated`;
 * - `error` — the requests could not be read.
 */
export type Billed =
  | { kind: "pending" }
  | { kind: "known"; usd: number; estimated: boolean }
  | { kind: "error"; message: string };

/** {@link Billed} of settled request rows. */
export function billedOf(
  rows: readonly Pick<ImageRequestRow, "state" | "costUsd" | "estimatedUsd">[],
): Billed {
  if (rows.length === 0) return { kind: "pending" };
  let usd = 0;
  let estimated = false;
  for (const r of rows) {
    if (r.state !== "done" && r.state !== "failed") return { kind: "pending" };
    if (r.costUsd === null) estimated = true;
    usd += r.costUsd ?? r.estimatedUsd;
  }
  return { kind: "known", usd, estimated };
}

/** A {@link Billed} in words: "$0.11", "~$0.11" when estimated, nothing while pending. */
export function billedWords(billed: Billed): string | null {
  switch (billed.kind) {
    case "pending":
      return null;
    case "known":
      return `${billed.estimated ? "~" : ""}${formatUsd(billed.usd)}`;
    case "error":
      return "cost unavailable";
  }
}

/** What one request cost ({@link Billed}). */
export function useRequestBilled(requestId: ImageRequestId): Billed {
  const read = useLive(imageRequests, { ids: [requestId] });
  return foldResource(read, {
    loading: (): Billed => ({ kind: "pending" }),
    error: (error): Billed => ({ kind: "error", message: error.message }),
    ready: billedOf,
  });
}

/** What a whole comparison cost ({@link Billed}). */
export function useComparisonBilled(comparisonId: ImageComparisonId): Billed {
  const read = useLive(imageRequests, { where: { comparisonId } });
  return foldResource(read, {
    loading: (): Billed => ({ kind: "pending" }),
    error: (error): Billed => ({ kind: "error", message: error.message }),
    ready: billedOf,
  });
}
