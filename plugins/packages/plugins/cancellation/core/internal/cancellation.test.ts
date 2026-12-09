import { describe, expect, it } from "bun:test";
import {
  CancelledByCaller,
  createCancellation,
  isCancelledByCaller,
} from "./cancellation";

describe("createCancellation", () => {
  it("aborts with a CancelledByCaller naming the work", () => {
    const c = createCancellation("hold watch");
    expect(c.signal.aborted).toBe(false);
    c.cancel();
    expect(c.signal.aborted).toBe(true);
    const reason: unknown = c.signal.reason;
    expect(isCancelledByCaller(reason)).toBe(true);
    expect((reason as CancelledByCaller).what).toBe("hold watch");
  });

  it("keeps the platform's AbortError shape, so existing checks still read it", () => {
    const c = createCancellation("x");
    c.cancel();
    const reason = c.signal.reason as DOMException;
    expect(reason).toBeInstanceOf(DOMException);
    expect(reason.name).toBe("AbortError");
  });

  it("is idempotent: a second cancel keeps the first reason", () => {
    const c = createCancellation("x");
    c.cancel();
    const first: unknown = c.signal.reason;
    c.cancel();
    expect(c.signal.reason).toBe(first);
  });

  it("a platform abort is not a caller's cancellation", () => {
    const ctrl = new AbortController();
    ctrl.abort();
    expect(isCancelledByCaller(ctrl.signal.reason)).toBe(false);
    expect(isCancelledByCaller(new Error("x"))).toBe(false);
  });
});
