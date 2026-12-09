import { useEffect, useState } from "react";
import { createCancellation } from "@plugins/packages/plugins/cancellation/core";
import { pageTransport } from "@plugins/primitives/plugins/networking/plugins/page-transport/web";
import {
  beliefOf,
  holdWatchUrl,
  readHoldWatch,
  type BackendHold,
  type HoldBelief,
  type HoldWatchResult,
} from "../../core";

/**
 * How long to wait before asking again after the watch got no HTTP answer at
 * all — the gateway itself restarting, or the visitor's link down. A bound
 * around a peer that is gone (the held page's own 2 s), not a poll of the
 * hold: a watch that gets an answer is asked again only once that answer
 * says the wait ran out.
 */
const NO_ANSWER_RETRY_MS = 2_000;

/**
 * One hold watch: the gateway's own public path on the page's host
 * (`HOLD_WATCH_PATH` — never edge-cached, and a deployed site's visitors
 * reach it too). Not an endpoint of the backend — the backend is what is down — so it
 * is the page transport's raw fetch.
 */
async function askHoldWatch(
  belief: HoldBelief,
  signal: AbortSignal,
): Promise<HoldWatchResult> {
  const res = await pageTransport.fetch(holdWatchUrl(belief), {
    cache: "no-store",
    signal,
  });
  return readHoldWatch(res);
}

/**
 * Whether this tab's backend is held (`gateway/held_page.go`, "Open tabs"),
 * with the hold's reason. While `watching` — the page's live socket is not
 * open — or while held, the tab keeps ONE long-wait watch open, which the
 * gateway answers the moment the hold begins or ends; a socket that is open
 * means a backend that serves, so nothing is asked then. A gateway that
 * predates the watch is asked once and then never again.
 */
export function useBackendHold(watching: boolean): BackendHold {
  const [hold, setHold] = useState<BackendHold>({ held: false });
  // Bumped to ask again: the gateway's wait ran out (204), or no answer came.
  const [round, setRound] = useState(0);
  const [unsupported, setUnsupported] = useState(false);
  const active = !unsupported && (watching || hold.held);
  const belief = beliefOf(hold);

  useEffect(() => {
    if (!active) return;
    const watch = createCancellation("hold watch");
    let retry: ReturnType<typeof setTimeout> | null = null;
    void askHoldWatch(belief, watch.signal)
      .then((result) => {
        if (watch.signal.aborted) return;
        switch (result.kind) {
          case "changed":
            setHold(result.hold);
            return;
          case "unchanged":
            setRound((n) => n + 1);
            return;
          case "unsupported":
            setUnsupported(true);
            return;
        }
      })
      .catch((err: unknown) => {
        if (watch.signal.aborted) return;
        // fetch's network failure (a TypeError): no answer from the gateway.
        if (err instanceof TypeError) {
          retry = setTimeout(() => setRound((n) => n + 1), NO_ANSWER_RETRY_MS);
          return;
        }
        throw err;
      });
    return () => {
      watch.cancel();
      if (retry !== null) clearTimeout(retry);
    };
  }, [active, belief, round]);

  return hold;
}
