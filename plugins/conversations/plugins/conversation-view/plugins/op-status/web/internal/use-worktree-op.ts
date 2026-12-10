import { useMemo } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import {
  combineResources,
  mapResource,
  type ResourceUnavailable,
  type ResourceResult,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  opsInFlight,
  type OpRow,
} from "@plugins/debug/plugins/profiling/plugins/op-log/plugins/op-store/core";
import { OP_KINDS } from "@plugins/infra/plugins/worktree/core";
import { opsOfSlug } from "./op-lines";
import { useConversationOpSlug } from "./conversation-op-slug";

/**
 * Every in-flight op on the host — the ONE param-less `opsInFlight` (`all`)
 * subscription the banner and every sidebar chip share (it is boot-preloaded,
 * so it paints settled). Callers filter by slug on the client. The ops are
 * this machine's (`needsMachine`): under a host without the computer the read
 * is `unavailable` — its own arm, never an empty "nothing in flight".
 *
 * Only the kinds that read as their conversation working
 * (`OP_KINDS[kind].readsAsWorking`): a plain script run is an op in the op log
 * and the Ops views, but a watcher left running must not hold its
 * conversation's banner and chip on "working" for as long as it lives.
 */
export function useOpsInFlight():
  ResourceResult<OpRow[]> | ResourceUnavailable {
  const ops = useLive(opsInFlight);
  return useMemo(
    () =>
      mapResource(ops, (rows) =>
        rows.filter((r) => OP_KINDS[r.kind].readsAsWorking),
      ),
    [ops],
  );
}

/**
 * What a conversation shows right now: the highest-ranked in-flight op filed
 * under its op slug (`useConversationOpSlug` — its checkout's basename, or a
 * repo conversation's project-runner slug). A read rather than a nullable op,
 * so "the ops or the workspace have not loaded yet" (or failed to) can never
 * reach a caller as "idle": a ready `null` is a settled answer. An unknown
 * conversation (ready, no row) has no slug to key on, so it reads as ready
 * with no op. `unavailable` passes through from the ops.
 */
export function useWorktreeOp(
  conversationId: string,
): ResourceResult<OpRow | null> | ResourceUnavailable {
  const slug = useConversationOpSlug(conversationId);
  const ops = useOpsInFlight();
  return useMemo(
    () =>
      mapResource(combineResources({ slug, ops }), (d) =>
        d.slug === null ? null : (opsOfSlug(d.ops, d.slug)[0] ?? null),
      ),
    [slug, ops],
  );
}
