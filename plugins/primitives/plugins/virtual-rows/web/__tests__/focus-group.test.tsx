/**
 * A window inside a focus group (`dom/focus-group`): a key that moves to a row
 * the window is not drawing scrolls it in and focuses it once it mounts (the
 * window's `useFocusReveal`), and the group's tab stop row stays mounted
 * while scrolled away (pinned like a `keepMounted` row).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { ReactElement } from "react";
import {
  FocusGroup,
  useFocusSequence,
  useFocusStop,
} from "@plugins/primitives/plugins/dom/plugins/focus-group/web/testing";
import { VirtualRows } from "../internal/virtual-rows";

const ROW = 30;
const VIEWPORT = 300;
const items = Array.from({ length: 200 }, (_, i) => `r${i}`);

/** The scroller's offset, as jsdom keeps none. */
let offset = 0;

function Row({ id }: { id: string }): ReactElement {
  const stop = useFocusStop(id);
  return (
    <div {...stop} data-row>
      {id}
    </div>
  );
}

function List(): ReactElement {
  useFocusSequence({ keys: items });
  return (
    <div data-scroller style={{ overflowY: "auto" }}>
      <VirtualRows items={items} estimateSize={ROW} getKey={(x) => x}>
        {(id) => <Row id={id} />}
      </VirtualRows>
    </div>
  );
}

function scroller(): HTMLElement {
  return document.querySelector<HTMLElement>("[data-scroller]")!;
}

function row(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-focus-key="${id}"]`);
}

function scrollTo(top: number): void {
  offset = top;
  fireEvent.scroll(scroller());
}

beforeEach(() => {
  offset = 0;
  Element.prototype.scrollIntoView = () => {};
  const heightOf = (el: Element) =>
    // The row, and the window's wrapper around it (what it measures).
    el.hasAttribute("data-row") || el.hasAttribute("data-virtual-key")
      ? ROW
      : el.hasAttribute("data-scroller")
        ? VIEWPORT
        : 0;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      const h = heightOf(this);
      return { top: 0, bottom: h, height: h, width: 100 } as DOMRect;
    },
  );
  for (const prop of ["offsetHeight", "clientHeight"] as const)
    vi.spyOn(HTMLElement.prototype, prop, "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return heightOf(this);
    });
  // What a scroll may reach: the whole list.
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(
    function (this: Element) {
      return this.hasAttribute("data-scroller") ? items.length * ROW : 0;
    },
  );
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(100);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(100);
  vi.spyOn(HTMLElement.prototype, "scrollTop", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.hasAttribute("data-scroller") ? offset : 0;
    },
  );
  HTMLElement.prototype.scrollTo = function (
    this: HTMLElement,
    opts?: ScrollToOptions | number,
  ) {
    if (typeof opts === "object" && opts.top !== undefined) scrollTo(opts.top);
  } as HTMLElement["scrollTo"];
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

describe("VirtualRows in a FocusGroup", () => {
  it("draws the tab stop's row when it is set off screen", async () => {
    render(
      <FocusGroup preferred="r150">
        <List />
      </FocusGroup>,
    );
    await act(async () => {});
    expect(row("r150")).not.toBeNull();
    expect(row("r150")!.tabIndex).toBe(0);
    expect(row("r0")!.tabIndex).toBe(-1);
  });

  it("keeps the tab stop's row mounted while scrolled away", async () => {
    render(
      <FocusGroup>
        <List />
      </FocusGroup>,
    );
    await act(async () => {});
    act(() => row("r0")!.focus());
    expect(row("r0")!.tabIndex).toBe(0);
    act(() => scrollTo(3000));
    expect(row("r100")).not.toBeNull();
    expect(row("r1")).toBeNull();
    expect(row("r0")).not.toBeNull();
    expect(document.activeElement).toBe(row("r0"));
  });

  it("scrolls in and focuses a row a key moves to", async () => {
    render(
      <FocusGroup>
        <List />
      </FocusGroup>,
    );
    await act(async () => {});
    act(() => row("r0")!.focus());
    expect(row("r199")).toBeNull();
    await act(async () => {
      fireEvent.keyDown(row("r0")!, { key: "End" });
      // virtual-core writes its scroll in an animation frame.
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    expect(row("r199")).not.toBeNull();
    expect(document.activeElement).toBe(row("r199"));
  });
});
