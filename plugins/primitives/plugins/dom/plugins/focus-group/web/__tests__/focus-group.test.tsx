import { createPortal } from "@plugins/primitives/plugins/dom/plugins/focus-group/plugins/boundary/web";
import { memo, useState, type ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import {
  FocusFallback,
  FocusGroup,
  OutsideFocusGroup,
  useFocusField,
  useFocusReveal,
  useFocusSequence,
  useFocusStop,
  type FocusStopOptions,
} from "../internal/focus-group";

afterEach(cleanup);
beforeAll(() => {
  // jsdom draws no boxes: a reveal has nothing to scroll.
  Element.prototype.scrollIntoView = () => {};
});

/** Let the coalesced tab-stop resolve (a microtask) land. */
async function settle(): Promise<void> {
  await act(async () => {});
}

const renders = new Map<string, number>();

const Stop = memo(function Stop({
  id,
  options,
  children,
}: {
  id: string;
  options?: FocusStopOptions;
  children?: ReactNode;
}) {
  renders.set(id, (renders.get(id) ?? 0) + 1);
  const stop = useFocusStop(id, options);
  return (
    <div {...stop} data-testid={id}>
      {id}
      {children}
    </div>
  );
});

function el(id: string): HTMLElement {
  return screen.getByTestId(id);
}

function key(
  id: string,
  k: string,
  init: Partial<KeyboardEventInit> = {},
): boolean {
  return fireEvent.keyDown(el(id), { key: k, ...init });
}

function tabStops(): string[] {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-focus-key]"))
    .filter((e) => e.tabIndex === 0)
    .map((e) => e.dataset.focusKey!);
}

describe("FocusGroup", () => {
  it("has one tab stop, the first, and moves it with the arrows", async () => {
    render(
      <FocusGroup>
        <Stop id="a" />
        <Stop id="b" />
        <Stop id="c" />
      </FocusGroup>,
    );
    await settle();
    expect(tabStops()).toEqual(["a"]);
    act(() => el("a").focus());
    expect(key("a", "ArrowDown")).toBe(false);
    expect(document.activeElement).toBe(el("b"));
    expect(tabStops()).toEqual(["b"]);
    key("b", "End");
    expect(document.activeElement).toBe(el("c"));
    key("c", "Home");
    expect(document.activeElement).toBe(el("a"));
    // ←/→ belong to another axis in a vertical list.
    expect(key("a", "ArrowRight")).toBe(true);
    expect(document.activeElement).toBe(el("a"));
  });

  it("re-renders only the two stops a focus move changes", async () => {
    render(
      <FocusGroup>
        {Array.from({ length: 50 }, (_, i) => (
          <Stop key={i} id={`s${i}`} />
        ))}
      </FocusGroup>,
    );
    await settle();
    act(() => el("s10").focus());
    renders.clear();
    act(() => {
      key("s10", "ArrowDown");
    });
    expect(document.activeElement).toBe(el("s11"));
    expect([...renders.keys()].sort()).toEqual(["s10", "s11"]);
  });

  it("leaves keys from a control inside a stop alone, and never handles Escape", async () => {
    render(
      <FocusGroup>
        <Stop id="a">
          <input data-testid="rename" />
        </Stop>
        <Stop id="b" />
      </FocusGroup>,
    );
    await settle();
    const input = el("rename");
    act(() => input.focus());
    expect(fireEvent.keyDown(input, { key: "ArrowDown" })).toBe(true);
    expect(document.activeElement).toBe(input);
    act(() => el("a").focus());
    expect(key("a", "Escape")).toBe(true);
  });

  it("runs open on Enter and activate on Space", async () => {
    const open = vi.fn();
    const activate = vi.fn();
    render(
      <FocusGroup>
        <Stop id="a" options={{ open, activate }} />
        <Stop id="b" options={{ activate }} />
      </FocusGroup>,
    );
    await settle();
    key("a", "Enter");
    expect(open).toHaveBeenCalledTimes(1);
    expect(activate).not.toHaveBeenCalled();
    key("a", " ");
    expect(activate).toHaveBeenCalledTimes(1);
    key("b", "Enter");
    expect(activate).toHaveBeenCalledTimes(2);
  });

  it("joins a nested group into one walk with one tab stop", async () => {
    render(
      <FocusGroup>
        <Stop id="top" />
        <FocusGroup>
          <Stop id="inner-1" />
          <Stop id="inner-2" />
        </FocusGroup>
        <Stop id="bottom" />
      </FocusGroup>,
    );
    await settle();
    expect(tabStops()).toEqual(["top"]);
    act(() => el("top").focus());
    const visited = ["top"];
    for (let i = 0; i < 3; i++) {
      key(visited.at(-1)!, "ArrowDown");
      visited.push((document.activeElement as HTMLElement).dataset.focusKey!);
    }
    expect(visited).toEqual(["top", "inner-1", "inner-2", "bottom"]);
    expect(tabStops()).toEqual(["bottom"]);
  });

  it("lands Tab on the preferred stop", async () => {
    render(
      <FocusGroup preferred="b">
        <Stop id="a" />
        <Stop id="b" />
      </FocusGroup>,
    );
    await settle();
    expect(tabStops()).toEqual(["b"]);
  });

  it("leaves a stop that is mounted but not drawn out of the walk", async () => {
    // A row the icon rail does not draw (`rail="none"`: display: none from a
    // container query), a section kept warm while collapsed, a row folding
    // away (inert): End, ↓ and the tab stop never land on them.
    function Walk({ hidden }: { hidden: boolean }) {
      return (
        <FocusGroup>
          <div style={{ display: hidden ? "none" : undefined }}>
            <Stop id="first" />
          </div>
          <Stop id="a" />
          <div inert={hidden}>
            <Stop id="folding" />
          </div>
          <Stop id="b" />
          <div style={{ display: hidden ? "none" : undefined }}>
            <Stop id="new" />
          </div>
        </FocusGroup>
      );
    }
    const { rerender } = render(<Walk hidden />);
    await settle();
    expect(tabStops()).toEqual(["a"]);
    act(() => el("a").focus());
    key("a", "ArrowDown");
    expect(document.activeElement).toBe(el("b"));
    // ↓ from the last drawn stop is an edge: swallowed, focus stays.
    expect(key("b", "ArrowDown")).toBe(false);
    expect(document.activeElement).toBe(el("b"));
    key("b", "Home");
    expect(document.activeElement).toBe(el("a"));
    key("a", "End");
    expect(document.activeElement).toBe(el("b"));
    // Drawn again, they are back in the walk.
    rerender(<Walk hidden={false} />);
    key("b", "End");
    expect(document.activeElement).toBe(el("new"));
    key("new", "Home");
    expect(document.activeElement).toBe(el("first"));
  });

  it("is a group of one outside any group", () => {
    const activate = vi.fn();
    render(<Stop id="alone" options={{ activate }} />);
    expect(el("alone").tabIndex).toBe(0);
    key("alone", "Enter");
    expect(activate).toHaveBeenCalledTimes(1);
    expect(key("alone", "ArrowDown")).toBe(true);
  });
});

describe("useFocusSequence", () => {
  /** A list drawing only `drawn` of `keys`, with a reveal that draws more. */
  function Windowed({ keys }: { keys: string[] }) {
    const [drawn, setDrawn] = useState(() => new Set(keys.slice(0, 2)));
    useFocusSequence({ keys });
    useFocusReveal({
      has: (k) => keys.includes(k),
      reveal: (k) => setDrawn((prev) => new Set([...prev, k])),
      keep: (k) => setDrawn((prev) => new Set([...prev, k])),
      element: () => null,
    });
    return (
      <>
        {keys
          .filter((k) => drawn.has(k))
          .map((k) => (
            <Stop key={k} id={k} />
          ))}
      </>
    );
  }

  it("reaches a stop that is not mounted, focusing it when it mounts", async () => {
    render(
      <FocusGroup>
        <Windowed keys={["r0", "r1", "r2", "r3"]} />
      </FocusGroup>,
    );
    await settle();
    act(() => el("r1").focus());
    act(() => {
      key("r1", "End");
    });
    expect(document.activeElement).toBe(el("r3"));
  });

  it("walks in model order, not mount order", async () => {
    function Reversed() {
      useFocusSequence({ keys: ["x", "y", "z"] });
      return (
        <>
          <Stop id="z" />
          <Stop id="x" />
          <Stop id="y" />
        </>
      );
    }
    render(
      <FocusGroup>
        <Reversed />
      </FocusGroup>,
    );
    await settle();
    expect(tabStops()).toEqual(["x"]);
    act(() => el("x").focus());
    key("x", "ArrowDown");
    expect(document.activeElement).toBe(el("y"));
  });

  it("lets the segment's onKey act first", async () => {
    function Tree() {
      useFocusSequence({
        keys: ["p", "c"],
        onKey: (e, at) =>
          e.key === "ArrowRight" && at === "p"
            ? { kind: "focus", key: "c" }
            : { kind: "pass" },
      });
      return (
        <>
          <Stop id="p" />
          <Stop id="c" />
        </>
      );
    }
    render(
      <FocusGroup>
        <Tree />
      </FocusGroup>,
    );
    await settle();
    expect(key("p", "ArrowRight")).toBe(false);
    expect(document.activeElement).toBe(el("c"));
  });
});

describe("useFocusField", () => {
  function Picker() {
    const field = useFocusField();
    return (
      <>
        <input
          data-testid="search"
          ref={field.ref}
          onKeyDown={field.onKeyDown}
        />
        <Stop id="a" />
        <Stop id="b" />
      </>
    );
  }

  it("enters on ↓ and returns on ↑ from the first stop", async () => {
    render(
      <FocusGroup>
        <Picker />
      </FocusGroup>,
    );
    await settle();
    const search = el("search");
    act(() => search.focus());
    fireEvent.keyDown(search, { key: "ArrowDown" });
    expect(document.activeElement).toBe(el("a"));
    key("a", "ArrowUp");
    expect(document.activeElement).toBe(search);
  });
});

describe("grid movement", () => {
  it("moves ↓ to the tile below, measured", async () => {
    const boxes: Record<string, [number, number]> = {
      g0: [0, 0],
      g1: [110, 0],
      g2: [0, 110],
      g3: [110, 110],
    };
    const spy = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: HTMLElement) {
        const [x, y] = boxes[this.dataset.focusKey ?? ""] ?? [0, 0];
        return {
          left: x,
          top: y,
          width: 100,
          height: 100,
          x,
          y,
          right: x + 100,
          bottom: y + 100,
          toJSON: () => ({}),
        } as DOMRect;
      });
    render(
      <FocusGroup movement={{ kind: "grid" }}>
        {Object.keys(boxes).map((k) => (
          <Stop key={k} id={k} />
        ))}
      </FocusGroup>,
    );
    await settle();
    key("g1", "ArrowDown");
    expect(document.activeElement).toBe(el("g3"));
    key("g3", "ArrowLeft");
    expect(document.activeElement).toBe(el("g2"));
    key("g2", "ArrowUp");
    expect(document.activeElement).toBe(el("g0"));
    spy.mockRestore();
  });

  it("moves every way by a layout's rects, mounted or not, in a masonry", async () => {
    // Two columns, model order a0..a4 placed shortest-column first: a0 (tall)
    // left, a1 right, a2 right, a3 left, a4 right. a3 and a4 are not drawn.
    const rects: Record<
      string,
      { x: number; y: number; w: number; h: number }
    > = {
      a0: { x: 0, y: 0, w: 100, h: 250 },
      a1: { x: 110, y: 0, w: 100, h: 100 },
      a2: { x: 110, y: 110, w: 100, h: 100 },
      a3: { x: 0, y: 260, w: 100, h: 100 },
      a4: { x: 110, y: 220, w: 100, h: 100 },
    };
    const keys = Object.keys(rects);
    function Masonry() {
      const [drawn, setDrawn] = useState(() => new Set(keys.slice(0, 3)));
      useFocusSequence({
        keys,
        movement: { kind: "grid", rect: (k) => rects[k] },
      });
      useFocusReveal({
        has: (k) => k in rects,
        reveal: (k) => setDrawn((prev) => new Set([...prev, k])),
        keep: (k) => setDrawn((prev) => new Set([...prev, k])),
        element: () => null,
      });
      return (
        <>
          {keys
            .filter((k) => drawn.has(k))
            .map((k) => (
              <Stop key={k} id={k} />
            ))}
        </>
      );
    }
    render(
      <FocusGroup>
        <Masonry />
      </FocusGroup>,
    );
    await settle();
    act(() => el("a2").focus());
    // ← goes to the column beside, never to the previous tile in order (a1).
    act(() => {
      key("a2", "ArrowLeft");
    });
    expect(document.activeElement).toBe(el("a0"));
    // ↓ under a0 is a3, not drawn yet: revealed, then focused.
    act(() => {
      key("a0", "ArrowDown");
    });
    expect(document.activeElement).toBe(el("a3"));
    act(() => {
      key("a3", "ArrowRight");
    });
    expect(document.activeElement).toBe(el("a4"));
    // At the grid's side → stops (swallowed), focus stays.
    expect(key("a4", "ArrowRight")).toBe(false);
    expect(document.activeElement).toBe(el("a4"));
  });
});

describe("the tab stop's life", () => {
  it("is not displaced by a nested group joining", async () => {
    function Host({ more }: { more: boolean }) {
      return (
        <FocusGroup>
          <Stop id="a" />
          <Stop id="b" />
          {more && (
            <FocusGroup preferred="late">
              <Stop id="late" />
            </FocusGroup>
          )}
        </FocusGroup>
      );
    }
    const view = render(<Host more={false} />);
    await settle();
    act(() => el("b").focus());
    act(() => el("b").blur());
    view.rerender(<Host more />);
    await settle();
    expect(tabStops()).toEqual(["b"]);
  });

  it("stays on the focused stop when preferred changes, and moves once it is left", async () => {
    function Host({ preferred }: { preferred: string }) {
      return (
        <FocusGroup preferred={preferred}>
          <Stop id="a" />
          <Stop id="b" />
          <Stop id="c" />
        </FocusGroup>
      );
    }
    const view = render(<Host preferred="a" />);
    await settle();
    act(() => el("b").focus());
    view.rerender(<Host preferred="c" />);
    await settle();
    expect(tabStops()).toEqual(["b"]);
    act(() => el("b").blur());
    view.rerender(<Host preferred="a" />);
    await settle();
    expect(tabStops()).toEqual(["a"]);
  });

  it("drops a waiting stop once focus goes elsewhere", async () => {
    let mount: (k: string) => void = () => {};
    function Lazy() {
      const [drawn, setDrawn] = useState(() => new Set(["r0"]));
      mount = (k) => setDrawn((prev) => new Set([...prev, k]));
      useFocusSequence({ keys: ["r0", "r1"] });
      useFocusReveal({
        has: (k) => k === "r0" || k === "r1",
        reveal: () => {}, // a window that mounts it later, on its own
        keep: () => {},
        element: () => null,
      });
      return (
        <>
          {[...drawn].map((k) => (
            <Stop key={k} id={k} />
          ))}
        </>
      );
    }
    render(
      <>
        <FocusGroup>
          <Lazy />
        </FocusGroup>
        <input data-testid="elsewhere" />
      </>,
    );
    await settle();
    act(() => el("r0").focus());
    key("r0", "ArrowDown");
    act(() => el("elsewhere").focus());
    act(() => mount("r1"));
    expect(document.activeElement).toBe(el("elsewhere"));
  });

  it("keeps a group drawn through a portal (a popover, a sheet) out of the page's walk", async () => {
    // A tag picker opened from a gallery card: React context crosses the
    // popover's portal, and Home in the picker went to the first card. The
    // portal itself is the scope (boundary's createPortal): nothing to place.
    render(
      <FocusGroup>
        <Stop id="card-1" />
        <Stop id="card-2">
          {createPortal(
            <FocusGroup>
              <Stop id="row-1" />
              <Stop id="row-2" />
            </FocusGroup>,
            document.body,
          )}
        </Stop>
      </FocusGroup>,
    );
    await settle();
    // Two tab stops: the page's and the popover's.
    expect(tabStops()).toEqual(["card-1", "row-1"]);
    act(() => el("row-2").focus());
    key("row-2", "Home");
    expect(document.activeElement).toBe(el("row-1"));
    key("row-1", "End");
    expect(document.activeElement).toBe(el("row-2"));
  });

  it("keeps a loose stop drawn through a portal out of the page's walk", async () => {
    // A stop with no group of its own in the portal (a window's one button)
    // is a group of one, never a stop of the page's group.
    render(
      <FocusGroup>
        <Stop id="card-1" />
        <Stop id="card-2">
          {createPortal(<Stop id="lone" />, document.body)}
        </Stop>
      </FocusGroup>,
    );
    await settle();
    expect(tabStops()).toEqual(["card-1", "lone"]);
    act(() => el("card-2").focus());
    key("card-2", "End");
    expect(document.activeElement).toBe(el("card-2"));
  });

  it("lets a copy of a stop live outside the group", async () => {
    render(
      <FocusGroup>
        <Stop id="row" />
        <OutsideFocusGroup>
          <div data-testid="overlay">
            <Stop id="row" />
          </div>
        </OutsideFocusGroup>
      </FocusGroup>,
    );
    await settle();
    expect(tabStops()).toEqual(["row", "row"]);
  });
});

describe("losing the focused stop", () => {
  /** Rows `keys` with a header button before them, each row drawn unless in
   *  `gone`; rows in `hidden` stay mounted under display: none. */
  function Rows({
    keys,
    gone = [],
    hidden = [],
    fallback = false,
  }: {
    keys: string[];
    gone?: string[];
    hidden?: string[];
    fallback?: boolean;
  }) {
    const rows = keys
      .filter((k) => !gone.includes(k))
      .map((k) => (
        <div
          key={k}
          style={{ display: hidden.includes(k) ? "none" : undefined }}
        >
          <Stop id={k} />
        </div>
      ));
    return (
      <FocusGroup>
        <button data-testid="header">header</button>
        {fallback ? (
          <FocusFallback focus={() => el("header").focus()}>
            {rows}
          </FocusFallback>
        ) : (
          rows
        )}
        <input data-testid="elsewhere" />
      </FocusGroup>
    );
  }

  it("moves focus to the stop after it when it unmounts, else the one before", async () => {
    const { rerender } = render(<Rows keys={["a", "b", "c"]} />);
    await settle();
    act(() => el("b").focus());
    rerender(<Rows keys={["a", "b", "c"]} gone={["b"]} />);
    await settle();
    expect(document.activeElement).toBe(el("c"));
    rerender(<Rows keys={["a", "b", "c"]} gone={["b", "c"]} />);
    await settle();
    expect(document.activeElement).toBe(el("a"));
    // The arrow keys answer again: it is a stop of the walk.
    expect(tabStops()).toEqual(["a"]);
  });

  it("moves focus to the FocusFallback around it first", async () => {
    const { rerender } = render(<Rows keys={["a", "b"]} fallback />);
    await settle();
    act(() => el("b").focus());
    rerender(<Rows keys={["a", "b"]} gone={["a", "b"]} fallback />);
    await settle();
    expect(document.activeElement).toBe(el("header"));
  });

  it("gives focus back to the stop itself when it mounts again elsewhere", async () => {
    function Moving({ at }: { at: "top" | "bottom" }) {
      return (
        <FocusGroup>
          <div key={at === "top" ? "t" : "b"}>
            {at === "bottom" && <Stop id="x" />}
          </div>
          <Stop id="y" />
          <section>{at === "top" && <Stop id="moved" />}</section>
          <section>{at === "bottom" && <Stop id="moved" />}</section>
        </FocusGroup>
      );
    }
    const { rerender } = render(<Moving at="top" />);
    await settle();
    act(() => el("moved").focus());
    const before = el("moved");
    rerender(<Moving at="bottom" />);
    await settle();
    expect(el("moved")).not.toBe(before);
    expect(document.activeElement).toBe(el("moved"));
  });

  it("goes to where the segment says the stop now is", async () => {
    function Tree({ folded }: { folded: boolean }) {
      useFocusSequence({
        keys: folded ? ["root", "parent"] : ["root", "parent", "child"],
        lostTo: (k) => (k === "child" ? ["parent", "root"] : []),
      });
      return (
        <>
          <Stop id="root" />
          <Stop id="parent" />
          {!folded && <Stop id="child" />}
        </>
      );
    }
    const { rerender } = render(
      <FocusGroup>
        <Tree folded={false} />
        <Stop id="after" />
      </FocusGroup>,
    );
    await settle();
    act(() => el("child").focus());
    rerender(
      <FocusGroup>
        <Tree folded />
        <Stop id="after" />
      </FocusGroup>,
    );
    await settle();
    expect(document.activeElement).toBe(el("parent"));
  });

  it("rescues a stop hidden while focused (the browser blurs it)", async () => {
    const { rerender } = render(<Rows keys={["a", "b", "c"]} fallback />);
    await settle();
    act(() => el("b").focus());
    rerender(<Rows keys={["a", "b", "c"]} hidden={["b"]} fallback />);
    // The browser's focus fixup: a blur with nowhere to go.
    act(() => el("b").blur());
    await settle();
    expect(document.activeElement).toBe(el("header"));
  });

  it("moves focus to the fallback as soon as its stops are leaving", () => {
    function Section({ collapsed }: { collapsed: boolean }) {
      return (
        <FocusGroup>
          <button data-testid="header">header</button>
          <FocusFallback focus={() => el("header").focus()} leaving={collapsed}>
            <Stop id="a" />
            <Stop id="b" />
          </FocusFallback>
        </FocusGroup>
      );
    }
    const { rerender } = render(<Section collapsed={false} />);
    act(() => el("b").focus());
    // Still mounted and drawn — no blur from the browser needed.
    rerender(<Section collapsed />);
    expect(document.activeElement).toBe(el("header"));
  });

  it("gives focus back to a stop that is back in reach before the rescue", async () => {
    const { rerender } = render(<Rows keys={["a", "b", "c"]} />);
    await settle();
    act(() => el("b").focus());
    // A keyed move detaches the element for a moment: the browser blurs it.
    // Each step commits; nothing awaits between them, so the rescue (a
    // microtask) runs after the element is back.
    rerender(<Rows keys={["a", "b", "c"]} hidden={["b"]} />);
    act(() => el("b").blur());
    rerender(<Rows keys={["a", "b", "c"]} />);
    await settle();
    expect(document.activeElement).toBe(el("b"));
  });

  it("never takes focus back from where the user put it", async () => {
    const { rerender } = render(<Rows keys={["a", "b", "c"]} />);
    await settle();
    act(() => el("b").focus());
    act(() => el("elsewhere").focus());
    rerender(<Rows keys={["a", "b", "c"]} gone={["b"]} />);
    await settle();
    expect(document.activeElement).toBe(el("elsewhere"));
    // Blurred to the page by the user, its stop still drawn: left there.
    act(() => el("a").focus());
    act(() => el("a").blur());
    await settle();
    expect(document.activeElement).toBe(document.body);
  });

  it("does nothing when the whole group leaves", async () => {
    const { rerender } = render(<Rows keys={["a", "b"]} />);
    await settle();
    act(() => el("a").focus());
    rerender(<div />);
    await settle();
    expect(document.activeElement).toBe(document.body);
  });

  it("leaves a stop under visibility: hidden out of the walk", async () => {
    render(
      <FocusGroup>
        <Stop id="a" />
        <div style={{ visibility: "hidden" }}>
          <Stop id="unseen" />
        </div>
        <Stop id="b" />
      </FocusGroup>,
    );
    await settle();
    act(() => el("a").focus());
    key("a", "ArrowDown");
    expect(document.activeElement).toBe(el("b"));
  });
});
