import { act, cleanup, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { createPortal } from "@plugins/primitives/plugins/dom/plugins/focus-group/plugins/boundary/web";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setTouchMode } from "@plugins/primitives/plugins/dom/plugins/input-mode/web";
import { MultiSelectProvider } from "../internal/multi-select-provider";
import { SelectionCheckbox } from "../internal/selection-checkbox";
import { useTouchSelection } from "../internal/touch-selection";
import { useMultiSelect } from "../internal/use-multi-select";

afterEach(() => {
  cleanup();
  setTouchMode("auto");
});

const IDS = ["a", "b", "c"] as const;
const opened: string[] = [];

function Row({ id }: { id: string }): ReactNode {
  const touch = useTouchSelection(id);
  return (
    <div data-testid={id} {...touch} onClick={() => opened.push(id)}>
      <SelectionCheckbox id={id} />
      {id}
    </div>
  );
}

function Count(): ReactNode {
  const { selectedIds } = useMultiSelect();
  return <i data-testid="count">{[...selectedIds].sort().join(",")}</i>;
}

function mount() {
  return render(
    <MultiSelectProvider keep={null} orderedIds={IDS}>
      {IDS.map((id) => (
        <Row key={id} id={id} />
      ))}
      <Count />
    </MultiSelectProvider>,
  );
}

function longPress(el: HTMLElement, kind = "touch"): boolean {
  const menu = new PointerEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
    pointerType: kind,
  });
  act(() => {
    el.dispatchEvent(menu);
  });
  return menu.defaultPrevented;
}

describe("selection mode on touch", () => {
  it("never draws a box; a long-press selects (highlighted), then taps toggle", () => {
    act(() => setTouchMode("on"));
    opened.length = 0;
    const { getByTestId, container } = mount();
    expect(container.querySelectorAll("input[type=checkbox]")).toHaveLength(0);

    // At rest the row owns its hold (a touch drag stands down for it).
    expect(getByTestId("b").hasAttribute("data-hold-owner")).toBe(true);
    expect(longPress(getByTestId("b"))).toBe(true);
    expect(getByTestId("count").textContent).toBe("b");
    // Selection mode: no box, the selected row marked for its highlight,
    // and every row's hold is free to drag.
    expect(container.querySelectorAll("input[type=checkbox]")).toHaveLength(0);
    expect(getByTestId("b").hasAttribute("data-touch-selected")).toBe(true);
    expect(getByTestId("a").hasAttribute("data-touch-selected")).toBe(false);
    expect(getByTestId("a").hasAttribute("data-hold-owner")).toBe(false);

    act(() => getByTestId("a").click());
    expect(getByTestId("count").textContent).toBe("a,b");
    act(() => getByTestId("b").click());
    expect(getByTestId("count").textContent).toBe("a");
    // A tap in selection mode never opens the row.
    expect(opened).toEqual([]);

    act(() => getByTestId("a").click());
    expect(getByTestId("count").textContent).toBe("");
    // Out of the mode: a tap opens again.
    act(() => getByTestId("c").click());
    expect(opened).toEqual(["c"]);
  });

  it("leaves a tap in a portal opened from the row (a relayed action) to it", () => {
    act(() => setTouchMode("on"));
    const outside = document.body.appendChild(document.createElement("div"));
    const pressed = vi.fn();
    function PortalRow(): ReactNode {
      const touch = useTouchSelection("a");
      return (
        <div data-testid="a" {...touch}>
          a
          {createPortal(
            <button data-testid="relayed" onClick={pressed} />,
            outside,
          )}
        </div>
      );
    }
    const { getByTestId } = render(
      <MultiSelectProvider keep={null} orderedIds={IDS}>
        <PortalRow />
        <Count />
      </MultiSelectProvider>,
    );
    longPress(getByTestId("a"));
    expect(getByTestId("count").textContent).toBe("a");
    act(() => getByTestId("relayed").click());
    expect(pressed).toHaveBeenCalledOnce();
    expect(getByTestId("count").textContent).toBe("a");
    outside.remove();
  });

  it("leaves a long-press another handler claimed, and a mouse right-click", () => {
    act(() => setTouchMode("on"));
    const { getByTestId } = mount();
    const cell = getByTestId("a").appendChild(document.createElement("span"));
    const claim = vi.fn((e: Event) => e.preventDefault());
    cell.addEventListener("contextmenu", claim);
    longPress(cell);
    expect(claim).toHaveBeenCalledOnce();
    expect(getByTestId("count").textContent).toBe("");

    expect(longPress(getByTestId("b"), "mouse")).toBe(false);
    expect(getByTestId("count").textContent).toBe("");
  });

  it("does nothing off touch: the box is drawn (hover-revealed)", () => {
    act(() => setTouchMode("off"));
    const { getByTestId, container } = mount();
    expect(container.querySelectorAll("input[type=checkbox]")).toHaveLength(3);
    expect(longPress(getByTestId("a"))).toBe(false);
    expect(getByTestId("count").textContent).toBe("");
  });
});
