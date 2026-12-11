import { useCallback, useMemo } from "react";
import { useFetchEndpoint } from "@plugins/infra/plugins/endpoints/web";
import { useLive } from "@plugins/network/plugins/live/web";
import { foldResource } from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  acknowledgeHealthEndpoint,
  healthAcknowledgements,
  unacknowledgeHealthEndpoint,
} from "../../core";

/**
 * The acknowledged key per row id, or `loading` while not known yet. A failed
 * read keeps the last rows the server vouched for, else none: an
 * acknowledgeable row then shows amber — the loud side — never a grey the
 * user did not ask for.
 */
export function useAcknowledgedKeys(): ReadonlyMap<string, string> | "loading" {
  const result = useLive(healthAcknowledgements);
  return useMemo(() => {
    const byRow = (
      rows: readonly { rowId: string; ackKey: string }[],
    ): ReadonlyMap<string, string> | "loading" =>
      new Map(rows.map((r) => [r.rowId, r.ackKey]));
    return foldResource(result, {
      ready: byRow,
      loading: (): ReadonlyMap<string, string> | "loading" => "loading",
      error: (_error, stale) => byRow(stale ?? []),
    });
  }, [result]);
}

/** The stored key for one row, as `effectiveStatus` takes it. */
export function storedKeyOf(
  keys: ReadonlyMap<string, string> | "loading",
  rowId: string,
): string | undefined | "loading" {
  return keys === "loading" ? "loading" : keys.get(rowId);
}

/** Acknowledge `key` on `rowId`, or forget the row's acknowledgement. */
export function useAcknowledgeActions(): {
  acknowledge: (rowId: string, key: string) => Promise<void>;
  unacknowledge: (rowId: string) => Promise<void>;
} {
  const fetchEndpoint = useFetchEndpoint();
  const acknowledge = useCallback(
    async (rowId: string, key: string) => {
      await fetchEndpoint(
        acknowledgeHealthEndpoint,
        {},
        { body: { rowId, key } },
      );
    },
    [fetchEndpoint],
  );
  const unacknowledge = useCallback(
    async (rowId: string) => {
      await fetchEndpoint(unacknowledgeHealthEndpoint, {}, { body: { rowId } });
    },
    [fetchEndpoint],
  );
  return { acknowledge, unacknowledge };
}
