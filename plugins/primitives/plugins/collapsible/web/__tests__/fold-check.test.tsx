import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { useState } from "react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  FoldMotion,
} from "../internal/collapsible";
import {
  useCollapsible,
  type UseCollapsibleReturn,
} from "../internal/use-collapsible";
import {
  unanimatedDisclosureSink,
  type UnanimatedDisclosureFault,
} from "../internal/fold-check";

// The fold check only reads the fold registry; the tween never has to run.
// jsdom has no Web Animations API, and frames are held (never run).
const setupAnimate = Element.prototype.animate;
let faults: UnanimatedDisclosureFault[] = [];
let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  faults = [];
  unanimatedDisclosureSink.register((fault) => faults.push(fault));
  Element.prototype.animate = function () {
    return { onfinish: null, cancel: () => {} } as unknown as Animation;
  };
  vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 1);
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  unanimatedDisclosureSink.register(null);
  vi.restoreAllMocks();
  Element.prototype.animate = setupAnimate;
});

const press = (name: string) => fireEvent.click(screen.getByText(name));

/** The right shape: the FoldMotion is drawn whenever the trigger is. */
function Folds({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const { triggerProps, contentProps } = useCollapsible({ defaultOpen });
  return (
    <>
      <button {...triggerProps}>Toggle</button>
      <FoldMotion {...contentProps}>body</FoldMotion>
    </>
  );
}

describe("the fold check", () => {
  it("reports nothing for a FoldMotion drawn with its trigger", () => {
    render(<Folds />);
    press("Toggle");
    expect(screen.getByText("body")).not.toBeNull();
    expect(faults).toEqual([]);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("reports the deck-card shape — trigger in a child, the fold gated in the parent — as mounted-open", () => {
    function Trigger({ fold }: { fold: UseCollapsibleReturn }) {
      return <button {...fold.triggerProps}>Deck</button>;
    }
    function Card() {
      const fold = useCollapsible();
      return (
        <div>
          <Trigger fold={fold} />
          {fold.open ? (
            <FoldMotion {...fold.contentProps}>body</FoldMotion>
          ) : null}
        </div>
      );
    }
    render(<Card />);
    press("Deck");
    expect(faults).toHaveLength(1);
    expect(faults[0]!.cause).toBe("mounted-open");
    expect(faults[0]!.trigger).toBe(screen.getByText("Deck"));
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(String(consoleError.mock.calls[0]![0])).toMatch(/Compensates for/);
  });

  it("reports a hand-built region as no-fold", () => {
    function HandBuilt() {
      const { open, triggerProps } = useCollapsible();
      return (
        <>
          <button {...triggerProps}>Toggle</button>
          {open && <div role="region">body</div>}
        </>
      );
    }
    render(<HandBuilt />);
    press("Toggle");
    expect(faults.map((f) => f.cause)).toEqual(["no-fold"]);
  });

  it("reports a trigger drawn over a loading branch with no fold as no-fold", () => {
    function Loading() {
      const { triggerProps } = useCollapsible();
      return (
        <>
          <button {...triggerProps}>Toggle</button>
          <p>Loading…</p>
        </>
      );
    }
    render(<Loading />);
    press("Toggle");
    expect(faults.map((f) => f.cause)).toEqual(["no-fold"]);
  });

  it("reports a fold gated behind an early return as mounted-open", () => {
    function Body({ fold }: { fold: UseCollapsibleReturn }) {
      if (!fold.open) return null;
      return <FoldMotion {...fold.contentProps}>body</FoldMotion>;
    }
    function Gated() {
      const fold = useCollapsible();
      return (
        <>
          <button {...fold.triggerProps}>Toggle</button>
          <Body fold={fold} />
        </>
      );
    }
    render(<Gated />);
    press("Toggle");
    expect(faults.map((f) => f.cause)).toEqual(["mounted-open"]);
  });

  it("reports nothing for content that starts open, nor for a close", () => {
    render(<Folds defaultOpen />);
    press("Toggle");
    expect(faults).toEqual([]);
  });

  it("reports nothing when content that started open is closed and opened again", () => {
    render(<Folds defaultOpen />);
    press("Toggle");
    press("Toggle");
    expect(faults).toEqual([]);
  });

  it("reports nothing for a reopen mid-fold", () => {
    render(<Folds />);
    press("Toggle");
    press("Toggle");
    // Still folding away (frames never run): the box is kept, and reopens.
    press("Toggle");
    expect(faults).toEqual([]);
  });

  it("reports nothing for content warmed before it opens", () => {
    render(<Folds />);
    fireEvent.focus(screen.getByText("Toggle"));
    press("Toggle");
    expect(faults).toEqual([]);
  });

  it("reports nothing for a controlled flip onto a drawn fold", () => {
    function Controlled() {
      const [open, setOpen] = useState(false);
      const fold = useCollapsible({ open, onOpenChange: setOpen });
      return (
        <>
          <button onClick={() => setOpen(true)}>Open</button>
          <FoldMotion {...fold.contentProps}>body</FoldMotion>
        </>
      );
    }
    render(<Controlled />);
    press("Open");
    expect(faults).toEqual([]);
  });

  it("reports nothing for the compound Collapsible", () => {
    render(
      <Collapsible>
        <CollapsibleTrigger>Toggle</CollapsibleTrigger>
        <CollapsibleContent>body</CollapsibleContent>
      </Collapsible>,
    );
    press("Toggle");
    expect(faults).toEqual([]);
  });

  it("checks every part: one drawn and one not reports the missing one", () => {
    function Parts({ both }: { both: boolean }) {
      const fold = useCollapsible({ parts: ["a", "b"] });
      return (
        <>
          <button {...fold.triggerProps}>Toggle</button>
          <FoldMotion {...fold.partProps("a")}>a</FoldMotion>
          {both && <FoldMotion {...fold.partProps("b")}>b</FoldMotion>}
        </>
      );
    }
    const { unmount } = render(<Parts both />);
    press("Toggle");
    expect(faults).toEqual([]);
    unmount();
    render(<Parts both={false} />);
    press("Toggle");
    expect(faults.map((f) => f.cause)).toEqual(["no-fold"]);
  });

  it("reports nothing under prefers-reduced-motion", () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query: string) =>
        ({
          matches: query.includes("reduce"),
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    );
    function HandBuilt() {
      const { triggerProps } = useCollapsible();
      return <button {...triggerProps}>Toggle</button>;
    }
    render(<HandBuilt />);
    press("Toggle");
    expect(faults).toEqual([]);
  });

  it("runs nothing in a static render", () => {
    act(() => {
      renderToString(<Folds defaultOpen />);
    });
    expect(faults).toEqual([]);
  });
});
