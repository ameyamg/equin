import { act, cleanup, render, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  installStorage,
  QuotaStorage,
} from "@plugins/primitives/plugins/dom/plugins/web-storage/web/testing";
import {
  flushKept,
  KeepScope,
} from "@plugins/primitives/plugins/kept-state/web";
import { FoldMotion } from "../internal/collapsible";
import {
  useCollapsible,
  type UseCollapsibleOptions,
  type UseCollapsibleReturn,
} from "../internal/use-collapsible";
import { useExpandAll } from "../internal/use-expand-all";

beforeAll(() => {
  installStorage("local", new QuotaStorage());
  installStorage("session", new QuotaStorage());
});
afterEach(cleanup);

/** A collapsible drawn as its callers draw it — the content bag on a
 *  FoldMotion — so opening it is a fold the fold check finds. */
function renderFold(
  options: UseCollapsibleOptions,
  wrapper: (props: { children: ReactNode }) => ReactNode,
) {
  const result = { current: null as unknown as UseCollapsibleReturn };
  function Fold() {
    const fold = useCollapsible(options);
    result.current = fold;
    return <FoldMotion {...fold.contentProps}>body</FoldMotion>;
  }
  const { unmount } = render(<Fold />, { wrapper });
  return { result, unmount };
}

let n = 0;
function inPlace(segment: string) {
  return ({ children }: { children: ReactNode }) => (
    <KeepScope segment="t:tab">
      <KeepScope segment={segment}>{children}</KeepScope>
    </KeepScope>
  );
}

describe("a kept collapsible", () => {
  it("gives its open state back on a remount of the same place", () => {
    const wrapper = inPlace(`p:${++n}`);
    const a = renderFold({ keep: "details" }, wrapper);
    act(() => a.result.current.toggle());
    expect(a.result.current.open).toBe(true);
    a.unmount();
    flushKept();

    const again = renderFold({ keep: "details" }, wrapper);
    expect(again.result.current.open).toBe(true);
    const other = renderFold({ keep: "other" }, wrapper);
    expect(other.result.current.open).toBe(false);
  });

  it("is not kept without `keep`, nor when controlled", () => {
    const wrapper = inPlace(`p:${++n}`);
    const a = renderFold({}, wrapper);
    act(() => a.result.current.toggle());
    a.unmount();
    flushKept();
    expect(renderFold({}, wrapper).result.current.open).toBe(false);

    const controlled = renderFold({ open: false, keep: "c" }, wrapper);
    act(() => controlled.result.current.toggle());
    controlled.unmount();
    flushKept();
    expect(renderFold({ keep: "c" }, wrapper).result.current.open).toBe(false);
  });
});

describe("useExpandAll", () => {
  it("keeps the expanded ids under its key", () => {
    const wrapper = inPlace(`p:${++n}`);
    const ids = ["a", "b"];
    const a = renderHook(() => useExpandAll(ids, { keep: "files" }), {
      wrapper,
    });
    act(() => a.result.current.toggle("b"));
    a.unmount();
    flushKept();
    const again = renderHook(() => useExpandAll(ids, { keep: "files" }), {
      wrapper,
    });
    expect([...again.result.current.expanded]).toEqual(["b"]);
    act(() => again.result.current.toggleAll());
    expect(again.result.current.allExpanded).toBe(true);
  });
});
