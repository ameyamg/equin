import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  FoldMotion,
  useCollapsibleContext,
} from "../internal/collapsible";
import { useCollapsible } from "../internal/use-collapsible";
import { foldsUnder, type FoldToken } from "../internal/fold-token";

afterEach(cleanup);

describe("the fold token", () => {
  it("names the region: the trigger's aria-controls is the FoldMotion's id", () => {
    function Own() {
      const { triggerProps, contentProps } = useCollapsible({
        defaultOpen: true,
      });
      return (
        <>
          <button {...triggerProps}>Own</button>
          <FoldMotion {...contentProps}>body</FoldMotion>
        </>
      );
    }
    render(<Own />);
    const region = screen.getByRole("region");
    expect(region.id).not.toBe("");
    expect(screen.getByText("Own").getAttribute("aria-controls")).toBe(
      region.id,
    );
  });

  it("hands out no id: the content bag is open, warm and the token", () => {
    let keys: string[] = [];
    function Own() {
      const { contentProps } = useCollapsible();
      keys = Object.keys(contentProps).sort();
      return null;
    }
    render(<Own />);
    expect(keys).toEqual(["fold", "open", "warm"]);
  });

  it("a mounted FoldMotion registers under its token, and leaves on unmount", () => {
    let token: FoldToken | null = null;
    function Own({ show }: { show: boolean }) {
      const { contentProps } = useCollapsible({ defaultOpen: true });
      token = contentProps.fold;
      return show ? <FoldMotion {...contentProps}>body</FoldMotion> : null;
    }
    const { rerender } = render(<Own show />);
    expect(foldsUnder(token!).size).toBe(1);
    expect([...foldsUnder(token!)][0]!.open).toBe(true);
    rerender(<Own show={false} />);
    expect(foldsUnder(token!).size).toBe(0);
  });

  it("a closed, cold FoldMotion draws nothing but is registered: a flip reaches it", () => {
    let token: FoldToken | null = null;
    function Own() {
      const { triggerProps, contentProps } = useCollapsible();
      token = contentProps.fold;
      return (
        <>
          <button {...triggerProps}>Own</button>
          <FoldMotion {...contentProps}>body</FoldMotion>
        </>
      );
    }
    render(<Own />);
    expect(screen.queryByText("body")).toBeNull();
    expect([...foldsUnder(token!)]).toEqual([{ open: false, opened: false }]);
    fireEvent.click(screen.getByText("Own"));
    // Saw the flip while mounted: it unfolds.
    expect([...foldsUnder(token!)]).toEqual([{ open: true, opened: true }]);
  });

  it("a FoldMotion mounted already open did not see a flip", () => {
    let token: FoldToken | null = null;
    function Own() {
      const { contentProps } = useCollapsible({ defaultOpen: true });
      token = contentProps.fold;
      return <FoldMotion {...contentProps}>body</FoldMotion>;
    }
    render(<Own />);
    expect([...foldsUnder(token!)]).toEqual([{ open: true, opened: false }]);
  });

  it("refuses a token the hook did not mint", () => {
    const forged = Object.freeze({}) as FoldToken;
    expect(() => foldsUnder(forged)).toThrow(/did not mint/);
  });

  it("keeps the region id across renders", () => {
    const ids: string[] = [];
    function Own({ n }: { n: number }) {
      const { triggerProps } = useCollapsible({ defaultOpen: true });
      ids.push(triggerProps["aria-controls"]);
      return <span>{n}</span>;
    }
    const { rerender } = render(<Own n={1} />);
    rerender(<Own n={2} />);
    expect(ids[0]).toBe(ids[1]);
  });
});

describe("parts: one trigger over several regions", () => {
  function Parts({ keys }: { keys: readonly ("a" | "b")[] }) {
    const { triggerProps, partProps } = useCollapsible({
      defaultOpen: true,
      parts: keys,
    });
    return (
      <>
        <button {...triggerProps}>More</button>
        <FoldMotion {...partProps("a")} data-testid="a">
          A
        </FoldMotion>
        <FoldMotion {...partProps("b")} data-testid="b">
          B
        </FoldMotion>
      </>
    );
  }

  it("the trigger controls every part, each its own region", () => {
    render(<Parts keys={["a", "b"]} />);
    const a = screen.getByTestId("a");
    const b = screen.getByTestId("b");
    expect(a.id).not.toBe(b.id);
    expect(a.getAttribute("role")).toBe("region");
    expect(screen.getByText("More").getAttribute("aria-controls")).toBe(
      `${a.id} ${b.id}`,
    );
  });

  it("keeps each part's id when the parts array is re-created", () => {
    const { rerender } = render(<Parts keys={["a", "b"]} />);
    const before = screen.getByTestId("a").id;
    rerender(<Parts keys={["a", "b"]} />);
    expect(screen.getByTestId("a").id).toBe(before);
  });

  it("never reuses an id when a key is added after another was dropped", () => {
    function Swap({ keys }: { keys: readonly string[] }) {
      const { triggerProps } = useCollapsible({ parts: keys });
      return <button {...triggerProps}>T</button>;
    }
    const { rerender } = render(<Swap keys={["a", "b"]} />);
    rerender(<Swap keys={["b", "c"]} />);
    const ids = screen.getByText("T").getAttribute("aria-controls")!.split(" ");
    expect(new Set(ids).size).toBe(2);
  });

  it("an empty parts list names no region", () => {
    function None() {
      const { triggerProps } = useCollapsible({ parts: [] as string[] });
      return <button {...triggerProps}>T</button>;
    }
    render(<None />);
    expect(screen.getByText("T").getAttribute("aria-controls")).toBe("");
  });

  it("throws for a part it was not given", () => {
    function Missing() {
      const { partProps } = useCollapsible({ parts: ["a"] });
      return (
        <FoldMotion {...partProps("b" as "a")} data-testid="b">
          B
        </FoldMotion>
      );
    }
    expect(() => render(<Missing />)).toThrow(/no part "b"/);
  });
});

describe("the compound context", () => {
  it("carries the trigger and content bags, and CollapsibleContent is the region", () => {
    let ctxKeys: string[] = [];
    function Probe() {
      ctxKeys = Object.keys(useCollapsibleContext()!).sort();
      return null;
    }
    render(
      <Collapsible defaultOpen>
        <CollapsibleTrigger>Head</CollapsibleTrigger>
        <Probe />
        <CollapsibleContent>body</CollapsibleContent>
      </Collapsible>,
    );
    expect(ctxKeys).toEqual([
      "contentProps",
      "open",
      "toggle",
      "triggerControlProps",
    ]);
    expect(screen.getByText("Head").getAttribute("aria-controls")).toBe(
      screen.getByRole("region").id,
    );
  });
});
