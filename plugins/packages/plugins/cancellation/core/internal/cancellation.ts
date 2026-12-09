// Cancelling work the code itself started.
//
// `AbortController.abort()` with no argument rejects everything listening to
// its signal with an anonymous `DOMException` ("signal is aborted without
// reason"), made at the abort() call — so a rejection of it reads like any
// other failure, with the canceller's frame on top. Our own chains tell it
// apart by checking `signal.aborted`, but a promise someone ELSE derived from
// the work and left unhandled cannot be told apart: equin.ai/demo, 2026-12-09
// (report-1796790977-q2i10n), a visitor's browser extension had wrapped
// `window.fetch` in the page's world with a side chain that catches nothing,
// so the hold watch's (handled) abort on unmount surfaced there as an
// unhandled rejection, reported as a crash in our cleanup.
//
// Here the reason is the canceller's own type, naming the work: wherever the
// rejection surfaces, it says "this was asked for", and the crash collector
// does not file it (reports/crash).

/**
 * The reason of an abort the code asked for. A `DOMException` named
 * `AbortError`, as the platform's own reason is, so every check written for
 * that (`err.name === "AbortError"`, `instanceof DOMException`) still holds.
 */
export class CancelledByCaller extends DOMException {
  /** The work that was cancelled, as the canceller named it. */
  readonly what: string;
  constructor(what: string) {
    super(`cancelled by its caller: ${what}`, "AbortError");
    this.what = what;
  }
}

/** Whether `err` is an abort the code asked for ({@link CancelledByCaller}). */
export function isCancelledByCaller(err: unknown): err is CancelledByCaller {
  return err instanceof CancelledByCaller;
}

/** A signal to hand to cancellable work, and the one way to cancel it. */
export interface Cancellation {
  readonly signal: AbortSignal;
  /** Abort `signal` with a {@link CancelledByCaller} naming the work. Idempotent. */
  cancel(): void;
}

/**
 * A cancellation for `what` (the work, in words: "hold watch",
 * "asset bytes /x.png"). Its `cancel()` aborts with a
 * {@link CancelledByCaller} — never the platform's anonymous reason.
 */
export function createCancellation(what: string): Cancellation {
  const controller = new AbortController();
  return {
    signal: controller.signal,
    cancel: () => {
      if (!controller.signal.aborted)
        controller.abort(new CancelledByCaller(what));
    },
  };
}
