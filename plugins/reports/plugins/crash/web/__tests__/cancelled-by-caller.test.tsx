// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { createCancellation } from "@plugins/packages/plugins/cancellation/core";

const report = vi.fn((_body: unknown) => Promise.resolve(null));
vi.mock("@plugins/reports/web", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  report,
}));

const { CrashCollector } = await import("../components/crash-collector");

/** An `unhandledrejection` event, its promise one that never settles. */
function rejection(reason: unknown) {
  const e = new Event("unhandledrejection") as PromiseRejectionEvent;
  Object.defineProperties(e, {
    promise: { value: new Promise(() => undefined) },
    reason: { value: reason },
  });
  return e;
}

// report-1796790977-q2i10n: an extension's fetch wrapper left the rejection of
// a fetch the page cancelled unhandled.
describe("CrashCollector, a cancellation the page asked for", () => {
  afterEach(() => {
    cleanup();
    report.mockClear();
  });

  it("is not filed", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    render(<CrashCollector />);
    const watch = createCancellation("hold watch");
    watch.cancel();
    window.dispatchEvent(rejection(watch.signal.reason));
    // A platform abort right after it IS filed: the collector ran both.
    const ctrl = new AbortController();
    ctrl.abort();
    window.dispatchEvent(rejection(ctrl.signal.reason));
    await vi.waitFor(() => expect(report).toHaveBeenCalledTimes(1));
    expect(report.mock.calls[0]![0]).toMatchObject({
      source: "browser-rejection",
      data: { errorType: "AbortError" },
    });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("cancelled by its caller: hold watch"),
    );
    warn.mockRestore();
  });
});
