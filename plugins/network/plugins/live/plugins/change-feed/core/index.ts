// The write-rate watch over the side tables pushed live sets fold: the serve
// registers each fold (`watchPushedFold`), the change feed notes every routed
// write (`notePushedFoldWrite`), and a watched table written past its budget
// emits `pushedFoldWriteHotSink` (drained by `reports/pushed-fold-writes`).
export {
  notePushedFoldWrite,
  PUSHED_FOLD_WINDOW_MS,
  PUSHED_FOLD_WRITE_BUDGET,
  pushedFoldWriteHotSink,
  watchPushedFold,
} from "./internal/pushed-fold-writes";
export type { PushedFoldWriteHot } from "./internal/pushed-fold-writes";
