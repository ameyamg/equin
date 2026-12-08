import { sinkHandler } from "@plugins/framework/plugins/server-core/core";
import { pushedFoldWriteHotSink } from "@plugins/network/plugins/live/plugins/change-feed/core";
import { recordReportDebounced } from "@plugins/reports/plugins/engine/server";
import { PUSHED_FOLD_WRITE_HOT_KIND } from "../../core";

// The watch emits at most once per window per table; the debounce keeps one
// row per table per 10 min across processes' restarts of that window.
const DEBOUNCE_MS = 10 * 60 * 1000;

/** change-feed's write-hot sink → a `pushed-fold-write-hot` report, debounced per table. */
export const writeHotHandler = sinkHandler(
  pushedFoldWriteHotSink,
  () => (body) => {
    recordReportDebounced(
      `${PUSHED_FOLD_WRITE_HOT_KIND}:${body.table}`,
      DEBOUNCE_MS,
      {
        kind: PUSHED_FOLD_WRITE_HOT_KIND,
        source: "server-pushed-fold-writes",
        message: `${body.table}: more than ${body.budget} writes in ${Math.round(body.windowMs / 60_000)} min, folded into ${body.collections.join(", ")}`,
        data: { ...body, collections: [...body.collections] },
      },
    );
  },
);
