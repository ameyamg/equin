import { afterEach, describe, expect, it } from "vitest";
import { useState, type ReactNode } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { setTouchMode } from "@plugins/primitives/plugins/dom/plugins/input-mode/web";
import { fakeLayoutWidths } from "@plugins/primitives/plugins/dom/plugins/element-size/web/testing";
import { useActionForm } from "@plugins/primitives/plugins/action-presentation/plugins/action-form/web";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import {
  RowActions,
  RowActionsMenu,
  RowActionsRelay,
  rowActionsAnchor,
} from "../internal/row-actions";

afterEach(cleanup);

const action = <button data-testid="act">x</button>;

/** An action offering a labelled row form, as `IconButton` does: it shows
 *  which form it was handed. */
function FormProbe() {
  const form = useActionForm({ shrinksTo: ["row"] });
  return <button data-testid="probe">{form}</button>;
}

describe("RowActions — a hover-revealed cluster mounts when its row is reached", () => {
  it("waits for the pointer on a row with a focus stop of its own", () => {
    render(
      <div data-testid="row" className={rowActionsAnchor}>
        <button>label</button>
        <RowActions>{action}</RowActions>
      </div>,
    );
    expect(screen.queryByTestId("act")).toBeNull();
    fireEvent.pointerOver(screen.getByText("label"));
    expect(screen.getByTestId("act")).toBeTruthy();
  });

  it("mounts when focus enters the row, so Tab reaches it next", () => {
    render(
      <div className={rowActionsAnchor}>
        <button>label</button>
        <RowActions>{action}</RowActions>
      </div>,
    );
    expect(screen.queryByTestId("act")).toBeNull();
    fireEvent.focusIn(screen.getByText("label"));
    expect(screen.getByTestId("act")).toBeTruthy();
  });

  it("stays mounted once reached", () => {
    render(
      <div className={rowActionsAnchor}>
        <button>label</button>
        <RowActions>{action}</RowActions>
      </div>,
    );
    fireEvent.pointerOver(screen.getByText("label"));
    fireEvent.pointerOut(screen.getByText("label"));
    expect(screen.getByTestId("act")).toBeTruthy();
  });

  it("mounts at once on a row Tab could not otherwise land in", () => {
    render(
      <div className={rowActionsAnchor}>
        <span>plain</span>
        <RowActions>{action}</RowActions>
      </div>,
    );
    expect(screen.getByTestId("act")).toBeTruthy();
  });

  it("mounts at once with no anchor to arm it", () => {
    render(
      <div>
        <button>label</button>
        <RowActions>{action}</RowActions>
      </div>,
    );
    expect(screen.getByTestId("act")).toBeTruthy();
  });

  it("never defers an in-flow cluster without a reserve, or an always-visible one", () => {
    render(
      <div className={rowActionsAnchor}>
        <button>label</button>
        <RowActions pin={null}>
          <button data-testid="in-flow">x</button>
        </RowActions>
        <RowActions alwaysVisible>
          <button data-testid="always">x</button>
        </RowActions>
      </div>,
    );
    expect(screen.getByTestId("in-flow")).toBeTruthy();
    expect(screen.getByTestId("always")).toBeTruthy();
  });
});

describe("RowActions pin={null} reserve — an in-flow cluster that holds its box", () => {
  /** The outermost node of the mounted cluster: the Stack around the buttons
   *  (ControlSizeProvider draws no element). */
  const mountedBox = () => screen.getByTestId("act").parentElement!;
  const placeholder = () => screen.getByLabelText("Actions");

  it("waits for its row, holding the same box (classes and size) it mounts into", () => {
    render(
      <div className={rowActionsAnchor}>
        <button>label</button>
        <RowActions pin={null} reserve={4} className="ml-auto">
          {action}
        </RowActions>
      </div>,
    );
    expect(screen.queryByTestId("act")).toBeNull();
    const before = placeholder();
    const beforeClass = before.className;
    const beforeStyle = before.getAttribute("style");
    expect(beforeStyle).toContain(
      "min-inline-size: calc(4 * var(--control-height-xs))",
    );
    expect(beforeStyle).toContain("min-block-size: var(--control-height-xs)");
    expect(before.children).toHaveLength(0);

    fireEvent.pointerOver(screen.getByText("label"));
    expect(screen.queryByLabelText("Actions")).toBeNull();
    expect(mountedBox().className).toBe(beforeClass);
    expect(mountedBox().getAttribute("style")).toBe(beforeStyle);
    expect(mountedBox().className).toContain("ml-auto");
    expect(mountedBox().className).toContain("justify-end");
  });

  it("a float holds its one-line box: floated, line-tall, no control-tall floor", () => {
    render(
      <div className={rowActionsAnchor}>
        <button>label</button>
        <RowActions pin={null} float reserve={5}>
          {action}
        </RowActions>
        prose
      </div>,
    );
    const before = placeholder();
    expect(before.className).toContain("float-right");
    expect(before.className).toContain("h-lh");
    expect(before.getAttribute("style")).not.toContain("min-block-size");
    const beforeClass = before.className;
    const beforeStyle = before.getAttribute("style");
    fireEvent.pointerOver(screen.getByText("label"));
    expect(mountedBox().className).toBe(beforeClass);
    expect(mountedBox().getAttribute("style")).toBe(beforeStyle);
  });

  it("defers even on a row with no other focus stop: the placeholder is one", () => {
    render(
      <div className={rowActionsAnchor}>
        <span>plain prose</span>
        <RowActions pin={null} float reserve={5}>
          {action}
        </RowActions>
      </div>,
    );
    expect(screen.queryByTestId("act")).toBeNull();
    expect(placeholder().tabIndex).toBe(0);
  });

  it("Tab landing on the placeholder mounts the cluster and hands focus to its first button", () => {
    render(
      <div className={rowActionsAnchor}>
        <span>plain prose</span>
        <RowActions pin={null} reserve={4}>
          <button data-testid="first">a</button>
          <button data-testid="last">b</button>
        </RowActions>
      </div>,
    );
    act(() => placeholder().focus());
    expect(document.activeElement).toBe(screen.getByTestId("first"));
  });

  it("Shift+Tab coming back from after the row hands focus to the last button", () => {
    render(
      <>
        <div className={rowActionsAnchor}>
          <span>plain prose</span>
          <RowActions pin={null} reserve={4}>
            <button data-testid="first">a</button>
            <button data-testid="last">b</button>
          </RowActions>
        </div>
        <button data-testid="after">after</button>
      </>,
    );
    act(() => screen.getByTestId("after").focus());
    act(() => placeholder().focus());
    expect(document.activeElement).toBe(screen.getByTestId("last"));
  });

  it("an always-visible reserved cluster mounts at once", () => {
    render(
      <div className={rowActionsAnchor}>
        <button>label</button>
        <RowActions pin={null} alwaysVisible reserve={4}>
          {action}
        </RowActions>
      </div>,
    );
    expect(screen.getByTestId("act")).toBeTruthy();
  });
});

describe('RowActions chrome="float" — a chip over a picture', () => {
  it("draws the buttons on a float-surface chip that hides while it holds no control", () => {
    render(
      <div className={rowActionsAnchor}>
        <RowActions pin={null} alwaysVisible chrome="float">
          <button data-testid="act">x</button>
        </RowActions>
      </div>,
    );
    const chip = screen.getByTestId("act").parentElement!;
    expect(chip.className).toContain("bg-float-fill");
    // Collapses when nothing renders: hidden unless it holds a control (a
    // slot's layout-neutral wrappers alone are not content).
    expect(chip.className).toContain("not-has-[button,a[href],input]:hidden");
  });

  it("a pinned float chip paints no scrim (its own backdrop replaces it)", () => {
    render(
      <div className={rowActionsAnchor}>
        <span>plain</span>
        <RowActions pin="top-right" chrome="float">
          <button data-testid="act">x</button>
        </RowActions>
      </div>,
    );
    const pin = screen.getByTestId("act").closest(".absolute")!;
    expect(pin.getAttribute("style") ?? "").not.toContain("scrim");
    expect(screen.getByTestId("act").parentElement!.className).toContain(
      "bg-float-fill",
    );
  });

  it("an unpinned hover-revealed float chip still waits for its row", () => {
    render(
      <div className={rowActionsAnchor}>
        <button>label</button>
        <RowActions pin={null} chrome="float">
          <button data-testid="act">x</button>
        </RowActions>
      </div>,
    );
    expect(screen.queryByTestId("act")).toBeNull();
    fireEvent.pointerOver(screen.getByText("label"));
    expect(screen.getByTestId("act")).toBeTruthy();
  });
});

describe("RowActions — a pinned cluster folds rather than cover its row", () => {
  const CLUSTER_WIDTH = 152;
  // jsdom lays nothing out: the anchor row is `rowWidth` wide, every other
  // box (the cluster) the width its buttons would take side by side.
  let restore = (): void => {};
  const layOut = (rowWidth: number) => {
    restore = fakeLayoutWidths((el) =>
      el.classList.contains("group/row-actions") ? rowWidth : CLUSTER_WIDTH,
    );
  };
  afterEach(() => restore());

  const row = (
    <div className={rowActionsAnchor}>
      <span>label</span>
      <RowActions>{action}</RowActions>
    </div>
  );

  it("shows its buttons on a row with room for them", () => {
    layOut(600);
    render(row);
    expect(screen.getByTestId("act")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Actions" })).toBeNull();
  });

  it("folds into one trigger on a narrow row, opening the same buttons", () => {
    layOut(284);
    render(row);
    expect(screen.queryByTestId("act")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Actions" }));
    expect(screen.getByTestId("act")).toBeTruthy();
  });

  it("keeps its actions as icons there, named by their tooltips", () => {
    layOut(284);
    render(
      <div className={rowActionsAnchor}>
        <span>label</span>
        <RowActions>
          <FormProbe />
        </RowActions>
      </div>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Actions" }));
    expect(screen.getByTestId("probe").textContent).toBe("full");
  });

  it("never folds a float chip", () => {
    layOut(100);
    render(
      <div className={rowActionsAnchor}>
        <span>label</span>
        <RowActions chrome="float">{action}</RowActions>
      </div>,
    );
    fireEvent.pointerOver(screen.getByText("label"));
    expect(screen.getByTestId("act")).toBeTruthy();
  });

  it("never folds an in-flow cluster", () => {
    layOut(100);
    render(
      <div className={rowActionsAnchor}>
        <span>label</span>
        <RowActions pin={null}>{action}</RowActions>
      </div>,
    );
    expect(screen.getByTestId("act")).toBeTruthy();
  });
});

describe("RowActions — on touch, a hover cluster opens by its row's long-press", () => {
  afterEach(() => setTouchMode("auto"));

  /** A finger's long-press, as gestures dispatches it. */
  const longPress = (el: Element) =>
    fireEvent(
      el,
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
    );

  it("draws nothing visible at rest: a visually hidden trigger, no buttons", () => {
    act(() => setTouchMode("on"));
    render(
      <div className={rowActionsAnchor}>
        <button>label</button>
        <RowActions>{action}</RowActions>
      </div>,
    );
    const more = screen.getByRole("button", { name: "Actions" });
    expect(more.className).toContain("sr-only");
    expect(screen.queryByTestId("act")).toBeNull();
  });

  it("opens the row's menu on a long-press anywhere on the row", () => {
    act(() => setTouchMode("on"));
    render(
      <div className={rowActionsAnchor}>
        <button>label</button>
        <RowActions>{action}</RowActions>
      </div>,
    );
    const more = screen.getByRole("button", { name: "Actions" });
    longPress(screen.getByText("label"));
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByTestId("act")).toBeTruthy();
  });

  it("leaves a long-press the row's own handler took (selection mode) alone", () => {
    act(() => setTouchMode("on"));
    render(
      <div
        className={rowActionsAnchor}
        onContextMenu={(e) => e.preventDefault()}
      >
        <button>label</button>
        <RowActions>{action}</RowActions>
      </div>,
    );
    longPress(screen.getByText("label"));
    expect(
      screen
        .getByRole("button", { name: "Actions" })
        .getAttribute("aria-expanded"),
    ).toBe("false");
  });

  it("makes one menu of a row's several clusters", () => {
    act(() => setTouchMode("on"));
    render(
      <div className={rowActionsAnchor}>
        <button>label</button>
        <RowActions pin={null}>
          <button data-testid="link">link</button>
        </RowActions>
        <RowActions pin={null}>
          <button data-testid="spread">spread</button>
        </RowActions>
      </div>,
    );
    // One way in: the first cluster's trigger; the other has none.
    expect(screen.getAllByRole("button", { name: "Actions" })).toHaveLength(1);
    longPress(screen.getByText("label"));
    const menu = screen.getByTestId("link").closest("[data-folded-actions]");
    expect(menu).not.toBeNull();
    expect(menu!.contains(screen.getByTestId("spread"))).toBe(true);
  });

  it("keeps a visible ⋯ where no row anchors it (no long-press to open by)", () => {
    act(() => setTouchMode("on"));
    render(<RowActions>{action}</RowActions>);
    const more = screen.getByRole("button", { name: "Actions" });
    expect(more.className).not.toContain("sr-only");
  });

  it("draws its buttons in a relay's target instead (the selection bar)", () => {
    act(() => setTouchMode("on"));
    const target = document.createElement("div");
    document.body.append(target);
    render(
      <div className={rowActionsAnchor}>
        <button>label</button>
        <RowActionsRelay target={target}>
          <RowActions>{action}</RowActions>
        </RowActionsRelay>
      </div>,
    );
    expect(target.contains(screen.getByTestId("act"))).toBe(true);
    expect(screen.queryByRole("button", { name: "Actions" })).toBeNull();
    target.remove();
  });

  it("ignores a relay off touch: the hover cluster stays in its row", () => {
    const target = document.createElement("div");
    document.body.append(target);
    render(
      <div className={rowActionsAnchor}>
        <span>plain</span>
        <RowActionsRelay target={target}>
          <RowActions>{action}</RowActions>
        </RowActionsRelay>
      </div>,
    );
    expect(target.contains(screen.getByTestId("act"))).toBe(false);
    target.remove();
  });

  it("lists its actions as labelled rows once opened (no tooltip names an icon under a finger)", () => {
    act(() => setTouchMode("on"));
    render(
      <div className={rowActionsAnchor}>
        <button>label</button>
        <RowActions>
          <FormProbe />
        </RowActions>
      </div>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Actions" }));
    expect(screen.getByTestId("probe").textContent).toBe("row");
  });

  it("draws what an action's own popup holds as itself, not as rows", () => {
    act(() => setTouchMode("on"));
    render(
      <div className={rowActionsAnchor}>
        <button>label</button>
        <RowActions>
          <Popover>
            <PopoverTrigger render={<button>Pick</button>} />
            <PopoverContent>
              <FormProbe />
            </PopoverContent>
          </Popover>
        </RowActions>
      </div>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Actions" }));
    fireEvent.click(screen.getByRole("button", { name: "Pick" }));
    expect(screen.getByTestId("probe").textContent).toBe("full");
  });

  it("leaves an alwaysVisible cluster as it is", () => {
    act(() => setTouchMode("on"));
    render(
      <div className={rowActionsAnchor}>
        <button>label</button>
        <RowActions alwaysVisible>{action}</RowActions>
      </div>,
    );
    expect(screen.getByTestId("act")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Actions" })).toBeNull();
  });

  it("draws a one-verb cluster at rest with onTouch=show", () => {
    act(() => setTouchMode("on"));
    render(
      <div className={rowActionsAnchor}>
        <button>label</button>
        <RowActions pin={null} onTouch="show">
          {action}
        </RowActions>
      </div>,
    );
    expect(screen.getByTestId("act")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Actions" })).toBeNull();
  });
});

describe("RowActionsMenu — entries only a fold carries", () => {
  afterEach(() => setTouchMode("auto"));

  const menu = (
    <RowActionsMenu>
      {(close) => (
        <button data-testid="entry" onClick={close}>
          Edit Title
        </button>
      )}
    </RowActionsMenu>
  );

  it("is listed under the buttons once the touch menu opens, and closes it", () => {
    act(() => setTouchMode("on"));
    render(
      <div className={rowActionsAnchor}>
        <button>label</button>
        <RowActions>
          {menu}
          {action}
        </RowActions>
      </div>,
    );
    expect(screen.queryByTestId("entry")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Actions" }));
    const entry = screen.getByTestId("entry");
    // Its own line after the buttons, whatever its place among the children.
    const line = entry.closest("[data-row-actions-menu]");
    expect(line).not.toBeNull();
    expect(
      screen.getByTestId("act").compareDocumentPosition(line!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const more = screen.getByRole("button", { name: "Actions" });
    expect(more.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(entry);
    // Closed (its content stays latched, hidden — the popover's rule).
    expect(more.getAttribute("aria-expanded")).toBe("false");
  });

  it("draws nothing in an unfolded cluster", () => {
    render(
      <div className={rowActionsAnchor}>
        <span>plain</span>
        <RowActions>
          {menu}
          {action}
        </RowActions>
      </div>,
    );
    expect(screen.getByTestId("act")).toBeTruthy();
    expect(screen.queryByTestId("entry")).toBeNull();
  });

  it("draws a ⋯ of its own in a cluster that does not fold", () => {
    act(() => setTouchMode("on"));
    render(
      <div className={rowActionsAnchor}>
        <button>label</button>
        <RowActions pin={null} alwaysVisible>
          {action}
          {menu}
        </RowActions>
      </div>,
    );
    expect(screen.getByTestId("act")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Actions" }));
    expect(screen.getByTestId("entry")).toBeTruthy();
  });

  it("keeps typing in an entry from reaching the row, and starts over on reopen", () => {
    act(() => setTouchMode("on"));
    let rowKeys = 0;
    function Draft(): ReactNode {
      const [typed, setTyped] = useState(false);
      return typed ? (
        <span data-testid="half-done" />
      ) : (
        <input aria-label="draft" onChange={() => setTyped(true)} />
      );
    }
    render(
      <div className={rowActionsAnchor} onKeyDown={() => rowKeys++}>
        <button>label</button>
        <RowActions>
          {action}
          <RowActionsMenu>{() => <Draft />}</RowActionsMenu>
        </RowActions>
      </div>,
    );
    const more = screen.getByRole("button", { name: "Actions" });
    fireEvent.click(more);
    const input = screen.getByLabelText("draft");
    fireEvent.keyDown(input, { key: " " });
    expect(rowKeys).toBe(0);
    fireEvent.change(input, { target: { value: "x" } });
    expect(screen.getByTestId("half-done")).toBeTruthy();
    fireEvent.click(more);
    fireEvent.click(more);
    expect(screen.queryByTestId("half-done")).toBeNull();
    expect(screen.getByLabelText("draft")).toBeTruthy();
  });
});
