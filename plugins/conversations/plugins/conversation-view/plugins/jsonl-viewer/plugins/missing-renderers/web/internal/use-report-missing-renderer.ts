import { useEffect } from "react";
import {
  EndpointAgentWriteRefusedError,
  useFetchEndpoint,
  useMachineAvailability,
} from "@plugins/infra/plugins/endpoints/web";
import { useDispatchOutcome } from "@plugins/primitives/plugins/slot-render/web";
import { reportMissingRenderer, type MissingRendererKind } from "../../core";

/** (kind, key) pairs this page already sent: one sighting per page is enough. */
const sent = new Set<string>();

/** Test-only: forget what this page sent. */
export function _resetSentMissingRenderers(): void {
  sent.clear();
}

/**
 * Called by a transcript dispatch slot's stand-in fallback: when the nearest
 * `.Dispatch` fell back (nothing renders this row), send the row's dispatch key
 * to the Missing renderers stream — once per page per (kind, key). A matched
 * dispatch drawing the generic view anyway (a tool call whose input its
 * renderer refused) is not a missing renderer and sends nothing.
 *
 * Seen, not written: which renderers exist is known only to the page, so a
 * row is sent when someone opens a transcript holding it.
 */
export function useReportMissingRenderer(
  kind: MissingRendererKind,
  conversationId: string | null,
): void {
  const outcome = useDispatchOutcome();
  const fetchEndpoint = useFetchEndpoint();
  // No machine (the website's demo): no supervisor to tell.
  const { available } = useMachineAvailability(reportMissingRenderer);
  // `pending` is no verdict: the renderer may still be loading.
  const key = outcome?.state === "fallback" ? outcome.key : null;
  useEffect(() => {
    if (key === null || !available) return;
    const id = `${kind}\0${key}`;
    if (sent.has(id)) return;
    sent.add(id);
    void fetchEndpoint(
      reportMissingRenderer,
      {},
      { body: { kind, key, conversationId } },
    ).catch((err: unknown) => {
      // An agent's browser on main is refused writes by design: not a fault.
      if (err instanceof EndpointAgentWriteRefusedError) return;
      throw err;
    });
  }, [key, available, kind, conversationId, fetchEndpoint]);
}
