import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { Component, type ReactNode } from "react";
import { useRowFold } from "../internal/use-row-fold";
import { RowFoldColumn } from "../internal/row-fold-column";

// What the CSSOM serializes `value` as: browsers (and jsdom since 31) write a
// declared value back in its canonical form (`minmax(0px, 1fr)`, the shortest
// `inset(…)`), so an inline style is compared against that, not a spelling.
function serialized(property: string, value: string): string {
  const probe = document.createElement("div");
  probe.style.setProperty(property, value);
  return probe.style.getPropertyValue(property);
}

// jsdom has neither the Web Animations API nor layout: stand in for both, and
// hold animation frames so a test decides when the next one runs. Every row is
// 20px tall, laid out one under the other in DOM order.
interface FakeAnimation {
  el: Element;
  keyframes: Keyframe[];
  onfinish: (() => void) | null;
  cancelled: boolean;
  cancel: () => void;
  startTime: number | null;
}
const setupAnimate = Element.prototype.animate;
let animations: FakeAnimation[] = [];
let frames: Map<number, FrameRequestCallback> = new Map();
let nextFrameId = 0;
const ROW = 20;

beforeEach(() => {
  animations = [];
  frames = new Map();
  Element.prototype.animate = function (this: Element, keyframes) {
    const anim: FakeAnimation = {
      el: this,
      keyframes: keyframes as Keyframe[],
      onfinish: null,
      cancelled: false,
      cancel() {
        this.cancelled = true;
      },
      startTime: null,
    };
    animations.push(anim);
    return anim as unknown as Animation;
  };
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
    frames.set(++nextFrameId, cb);
    return nextFrameId;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
    frames.delete(id);
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      const index = this.parentElement
        ? [...this.parentElement.children].indexOf(this)
        : 0;
      return DOMRect.fromRect({
        x: 0,
        y: index * ROW,
        width: 100,
        height: ROW,
      });
    },
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Element.prototype.animate = setupAnimate;
});

function nextFrame() {
  const pending = [...frames.values()];
  frames = new Map();
  act(() => pending.forEach((cb) => cb(performance.now())));
}

function List({
  items,
  openKeys,
  query,
  listedElsewhere,
}: {
  items: string[];
  openKeys: ReadonlySet<string> | undefined;
  query?: string;
  listedElsewhere?: ReadonlySet<string>;
}) {
  const fold = useRowFold({
    items,
    getKey: (s) => s,
    openKeys,
    isStandIn: (s) => s.endsWith(":loading"),
    query,
    unlisted: listedElsewhere && ((s) => (listedElsewhere.has(s) ? null : s)),
  });
  return (
    <div {...fold.hostProps}>
      {fold.items.map((item) => (
        <div key={item} {...fold.rowProps(item)}>
          {item}
        </div>
      ))}
    </div>
  );
}

const row = (key: string) =>
  document.querySelector<HTMLElement>(`[data-row-fold="${key}"]`);
const drawn = () =>
  [...document.querySelectorAll<HTMLElement>("[data-row-fold]")].map(
    (el) => el.dataset.rowFold,
  );
const rowAnimations = () =>
  animations.filter((a) => a.el.hasAttribute("data-row-fold"));
const host = () => document.querySelector<HTMLElement>("[data-row-fold-host]")!;
/** The tween of the host's bottom margin (what follows the host), if any. */
const followAnimation = () =>
  animations.find((a) => a.el === host() && a.keyframes.length > 0);
const clock = () => animations.find((a) => a.keyframes.length === 0)!;

const collapsed = ["a", "b"];
const expanded = ["a", "a1", "a2", "b"];

describe("useRowFold", () => {
  it("draws the first rows as they are", () => {
    render(<List items={expanded} openKeys={new Set(["a"])} />);
    expect(drawn()).toEqual(expanded);
    expect(frames.size).toBe(0);
    expect(animations).toHaveLength(0);
  });

  it("folds revealed rows in: pinned at the first frame, tweened from the next", () => {
    const { rerender } = render(
      <List items={collapsed} openKeys={new Set()} />,
    );
    rerender(<List items={expanded} openKeys={new Set(["a"])} />);
    // The commit: revealed rows clipped shut, the row below held where it was.
    expect(row("a1")!.style.clipPath).toBe(
      serialized("clip-path", "inset(0px 0px 20px 0px)"),
    );
    expect(row("a1")!.style.opacity).toBe("0");
    expect(row("a2")!.style.clipPath).toBe(
      serialized("clip-path", "inset(0px 0px 40px 0px)"),
    );
    expect(row("b")!.style.transform).toBe("translateY(-40px)");
    expect(row("a")!.style.transform).toBe("");
    // What follows the host is held where it was too: up by the revealed run.
    expect(host().style.marginBottom).toBe("-40px");
    expect(animations).toHaveLength(0);

    nextFrame();
    // The pin is released to the tween.
    expect(row("b")!.style.transform).toBe("");
    const byKey = new Map(
      rowAnimations().map((a) => [(a.el as HTMLElement).dataset.rowFold, a]),
    );
    expect([...byKey.keys()]).toEqual(["a1", "a2", "b"]);
    expect(byKey.get("a2")!.keyframes).toEqual([
      {
        transform: "translateY(0px)",
        clipPath: "inset(0px 0px 40px 0px)",
        opacity: 0,
      },
      {
        transform: "translateY(0px)",
        clipPath: "inset(0px 0px 0px 0px)",
        opacity: 1,
      },
    ]);
    expect(byKey.get("b")!.keyframes).toEqual([
      { transform: "translateY(-40px)" },
      { transform: "translateY(0px)" },
    ]);
    expect(host().style.marginBottom).toBe("");
    expect(followAnimation()!.keyframes).toEqual([
      { marginBottom: "-40px" },
      { marginBottom: "0px" },
    ]);
    expect(clock().startTime).not.toBeNull();
    act(() => clock().onfinish!());
    expect(rowAnimations().every((a) => a.cancelled)).toBe(true);
  });

  it("keeps hidden rows drawn and inert until they have folded away", () => {
    const { rerender } = render(
      <List items={expanded} openKeys={new Set(["a"])} />,
    );
    rerender(<List items={collapsed} openKeys={new Set()} />);
    expect(drawn()).toEqual(expanded);
    expect(row("a1")!.hasAttribute("inert")).toBe(true);
    expect(row("b")!.hasAttribute("inert")).toBe(false);

    nextFrame();
    const b = rowAnimations().find((a) => a.el === row("b"))!;
    expect(b.keyframes).toEqual([
      { transform: "translateY(0px)" },
      { transform: "translateY(-40px)" },
    ]);
    // What follows the host slides up with the rows, in layout, instead of
    // jumping when the hidden rows unmount.
    const follow = followAnimation()!;
    expect(follow.keyframes).toEqual([
      { marginBottom: "0px" },
      { marginBottom: "-40px" },
    ]);
    act(() => clock().onfinish!());
    expect(drawn()).toEqual(collapsed);
    expect(b.cancelled).toBe(true);
    expect(follow.cancelled).toBe(true);
  });

  it("folds a lazy node's children in when they replace its placeholder", () => {
    const { rerender } = render(
      <List items={collapsed} openKeys={new Set()} />,
    );
    rerender(
      <List items={["a", "a:loading", "b"]} openKeys={new Set(["a"])} />,
    );
    nextFrame();
    act(() => clock().onfinish!());
    animations = [];

    // The listing lands: no flip, but it is the toggle's reveal arriving.
    rerender(<List items={expanded} openKeys={new Set(["a"])} />);
    expect(drawn()).toEqual(["a", "a:loading", "a1", "a2", "b"]);
    expect(row("a:loading")!.hasAttribute("inert")).toBe(true);
    nextFrame();
    const folding = rowAnimations().map(
      (a) => (a.el as HTMLElement).dataset.rowFold,
    );
    expect(folding).toEqual(["a:loading", "a1", "a2", "b"]);
    act(() => clock().onfinish!());
    expect(drawn()).toEqual(expanded);

    // A later live change is live data again.
    animations = [];
    rerender(
      <List items={["a", "a1", "a2", "a3", "b"]} openKeys={new Set(["a"])} />,
    );
    expect(frames.size).toBe(0);
  });

  it("folds rows in that land after a toggle that revealed nothing yet", () => {
    const { rerender } = render(
      <List items={["g", "h"]} openKeys={new Set()} />,
    );
    // The toggle: open, but its rows are still on their way.
    rerender(<List items={["g", "h"]} openKeys={new Set(["g"])} />);
    expect(frames.size).toBe(0);
    rerender(<List items={["g", "g1", "h"]} openKeys={new Set(["g"])} />);
    nextFrame();
    expect(
      rowAnimations().map((a) => (a.el as HTMLElement).dataset.rowFold),
    ).toEqual(["g1", "h"]);
  });

  it("does not fold rows landing after a toggle that revealed real rows", () => {
    const { rerender } = render(
      <List items={["g", "h"]} openKeys={new Set()} />,
    );
    rerender(<List items={["g", "g1", "h"]} openKeys={new Set(["g"])} />);
    nextFrame();
    act(() => clock().onfinish!());
    animations = [];
    rerender(<List items={["g", "g0", "g1", "h"]} openKeys={new Set(["g"])} />);
    expect(frames.size).toBe(0);
  });

  it("draws a change with no disclosure as it lands", () => {
    const { rerender } = render(
      <List items={collapsed} openKeys={new Set(["a"])} />,
    );
    rerender(<List items={["a", "x", "b"]} openKeys={new Set(["a"])} />);
    rerender(<List items={["a", "b"]} openKeys={new Set(["a"])} />);
    expect(drawn()).toEqual(collapsed);
    expect(frames.size).toBe(0);
    expect(animations).toHaveLength(0);
  });

  // An owner that holds every parent of a hit open (a live tree's search):
  // the open set flips on each keystroke, but no keystroke is a toggle — and
  // a parent the search opened awaits nothing, so the next keystroke's rows
  // landing after it do not fold in either.
  it("folds nothing while a search moves the open set, typed or cleared", () => {
    const { rerender } = render(
      <List items={["p", "q", "r"]} openKeys={new Set()} />,
    );
    // Typed: the roots' hits, under their ancestors held open.
    rerender(
      <List items={["p", "p1", "r", "r1"]} openKeys={new Set(["p", "r"])} />,
    );
    // Narrowed: r keeps no hit under it, p gains one.
    rerender(<List items={["p", "p1", "p2", "r"]} openKeys={new Set(["p"])} />);
    // Cleared: the collapsed roots.
    rerender(<List items={["p", "q", "r"]} openKeys={new Set()} />);
    expect(drawn()).toEqual(["p", "q", "r"]);
    expect(frames.size).toBe(0);
    expect(animations).toHaveLength(0);
  });

  it("does not fold a list that declares no disclosures", () => {
    const { rerender } = render(
      <List items={collapsed} openKeys={undefined} />,
    );
    rerender(<List items={expanded} openKeys={undefined} />);
    expect(frames.size).toBe(0);
  });

  it("folds nothing under reduced motion", () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query) => ({ matches: true, media: query }) as MediaQueryList,
    );
    const { rerender } = render(
      <List items={expanded} openKeys={new Set(["a"])} />,
    );
    rerender(<List items={collapsed} openKeys={new Set()} />);
    expect(drawn()).toEqual(collapsed);
    expect(frames.size).toBe(0);
  });

  describe("departures", () => {
    it("a row leaving under the same query folds out, then drops", () => {
      const { rerender } = render(
        <List items={["a", "b", "c"]} openKeys={undefined} query="q" />,
      );
      rerender(<List items={["a", "c"]} openKeys={undefined} query="q" />);
      // Still drawn in its place, inert, while it folds away.
      expect(drawn()).toEqual(["a", "b", "c"]);
      expect(row("b")!.hasAttribute("inert")).toBe(true);
      nextFrame();
      expect(rowAnimations().map((a) => a.el)).toEqual([row("b"), row("c")]);
      act(() => clock().onfinish!());
      expect(drawn()).toEqual(["a", "c"]);
    });

    // Mail's Done all on an open bundle: the leaving row's own content (its
    // members) folds away too. The rows below move by the height the plan
    // read, so the leaver's box must not shrink under them meanwhile.
    it("a leaving row keeps its box until it has folded away", () => {
      const { rerender } = render(
        <List items={["a", "b", "c"]} openKeys={undefined} query="q" />,
      );
      row("b")!.style.height = "auto";
      rerender(<List items={["a", "c"]} openKeys={undefined} query="q" />);
      expect(row("b")!.style.height).toBe(`${ROW}px`);
      expect(row("b")!.style.overflow).toBe("clip");
      // A row staying is never held.
      expect(row("c")!.style.height).toBe("");
      nextFrame();
      expect(row("b")!.style.height).toBe(`${ROW}px`);
      act(() => clock().onfinish!());
      expect(drawn()).toEqual(["a", "c"]);
    });

    it("a leaving row's box is given back when its fold is cut short", () => {
      const { rerender } = render(
        <List items={["a", "b", "c", "d"]} openKeys={undefined} query="q" />,
      );
      row("b")!.style.height = "auto";
      rerender(<List items={["a", "c", "d"]} openKeys={undefined} query="q" />);
      const b = row("b")!;
      expect(b.style.height).toBe(`${ROW}px`);
      // Another departure mid-fold ends this one where it is.
      rerender(<List items={["a", "d"]} openKeys={undefined} query="q" />);
      expect(b.style.height).toBe("auto");
      expect(b.style.overflow).toBe("");
    });

    it("a change of query lands as is", () => {
      const { rerender } = render(
        <List items={["a", "b", "c"]} openKeys={undefined} query="q" />,
      );
      rerender(<List items={["a", "c"]} openKeys={undefined} query="q2" />);
      expect(drawn()).toEqual(["a", "c"]);
      expect(frames.size).toBe(0);
    });

    it("a row moving to another of the owner's lists lands as is", () => {
      const { rerender } = render(
        <List items={["a", "b", "c"]} openKeys={undefined} query="q" />,
      );
      rerender(
        <List
          items={["a", "c"]}
          openKeys={undefined}
          query="q"
          listedElsewhere={new Set(["b"])}
        />,
      );
      expect(drawn()).toEqual(["a", "c"]);
      expect(frames.size).toBe(0);
    });

    it("a row folding out stops drawing the commit it is listed elsewhere", () => {
      // The two reads of a move landing a commit apart: the row leaves here
      // first (it folds out), then turns up in another section — drawn
      // there, it must not still be drawn here (report-1797369717-ocsq8d).
      const { rerender } = render(
        <List items={["a", "b", "c"]} openKeys={undefined} query="q" />,
      );
      rerender(<List items={["a", "c"]} openKeys={undefined} query="q" />);
      expect(drawn()).toEqual(["a", "b", "c"]);
      expect(row("b")!.hasAttribute("inert")).toBe(true);
      rerender(
        <List
          items={["a", "c"]}
          openKeys={undefined}
          query="q"
          listedElsewhere={new Set(["b"])}
        />,
      );
      expect(drawn()).toEqual(["a", "c"]);
    });

    it("without a query, a row leaving lands as is", () => {
      const { rerender } = render(
        <List items={["a", "b", "c"]} openKeys={new Set()} />,
      );
      rerender(<List items={["a", "c"]} openKeys={new Set()} />);
      expect(drawn()).toEqual(["a", "c"]);
    });
  });
});

class Catch extends Component<
  { children: ReactNode; onError: (err: Error) => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: Error) {
    this.props.onError(err);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** A list drawn without some of the fold's props: what the asserts catch. */
function Unwired({
  items,
  openKeys,
  host,
  rows,
}: {
  items: string[];
  openKeys: ReadonlySet<string>;
  host: boolean;
  rows: boolean;
}) {
  const fold = useRowFold({ items, getKey: (s) => s, openKeys });
  return (
    <div {...(host ? fold.hostProps : {})}>
      {fold.items.map((item) => (
        <div key={item} {...(rows ? fold.rowProps(item) : {})}>
          {item}
        </div>
      ))}
    </div>
  );
}

describe("useRowFold: a fold that is not drawn fails loudly", () => {
  for (const [what, host, rows, message] of [
    ["no host", false, true, /no element carries its hostProps/],
    ["no marked rows", true, false, /no row of its host carries rowProps/],
  ] as const) {
    it(`throws on a fold with ${what}`, () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      const errors: Error[] = [];
      const ui = (items: string[], open: string[]) => (
        <Catch onError={(err) => errors.push(err)}>
          <Unwired
            items={items}
            openKeys={new Set(open)}
            host={host}
            rows={rows}
          />
        </Catch>
      );
      const { rerender } = render(ui(collapsed, []));
      // Drawn as it is: nothing folds, nothing to check.
      expect(errors).toEqual([]);
      rerender(ui(expanded, ["a"]));
      expect(errors.map((err) => err.message)).toEqual([
        expect.stringMatching(message),
      ]);
    });
  }

  it("a render drawing no row owes no host (a table's empty label)", () => {
    function EmptyLabel({
      items,
      open,
    }: {
      items: string[];
      open: ReadonlySet<string>;
    }) {
      const fold = useRowFold({ items, getKey: (s) => s, openKeys: open });
      return items.includes("a1") ? (
        <div {...fold.hostProps}>
          {fold.items.map((item) => (
            <div key={item} {...fold.rowProps(item)} />
          ))}
        </div>
      ) : (
        <p>Nothing here</p>
      );
    }
    const { rerender } = render(
      <EmptyLabel items={expanded} open={new Set(["a"])} />,
    );
    expect(() =>
      rerender(<EmptyLabel items={collapsed} open={new Set()} />),
    ).not.toThrow();
  });

  it("chrome beside a window scrolled away is no failure (a table's header)", () => {
    function Header({
      items,
      open,
    }: {
      items: string[];
      open: ReadonlySet<string>;
    }) {
      const fold = useRowFold({ items, getKey: (s) => s, openKeys: open });
      return (
        <div {...fold.hostProps}>
          <div {...fold.chromeProps}>Name</div>
          <div aria-hidden />
        </div>
      );
    }
    const { rerender } = render(<Header items={collapsed} open={new Set()} />);
    expect(() =>
      rerender(<Header items={expanded} open={new Set(["a"])} />),
    ).not.toThrow();
  });

  it("a host drawing nothing (a window scrolled away) is no failure", () => {
    function Empty({
      items,
      open,
    }: {
      items: string[];
      open: ReadonlySet<string>;
    }) {
      const fold = useRowFold({ items, getKey: (s) => s, openKeys: open });
      return <div {...fold.hostProps} />;
    }
    const { rerender } = render(<Empty items={collapsed} open={new Set()} />);
    expect(() =>
      rerender(<Empty items={expanded} open={new Set(["a"])} />),
    ).not.toThrow();
  });
});

const NONE: string[] = [];

describe("useRowFold().disclosure", () => {
  it("reads aria-expanded from openKeys", () => {
    function Probe({ open }: { open: ReadonlySet<string> }) {
      const fold = useRowFold({
        items: NONE,
        getKey: (s) => s,
        openKeys: open,
      });
      return (
        <>
          <button type="button" id="a" {...fold.disclosure("a")} />
          <button type="button" id="b" {...fold.disclosure("b")} />
        </>
      );
    }
    const expandedOf = (id: string) =>
      document.getElementById(id)!.getAttribute("aria-expanded");
    const { rerender } = render(<Probe open={new Set(["a"])} />);
    expect(expandedOf("a")).toBe("true");
    expect(expandedOf("b")).toBe("false");
    rerender(<Probe open={new Set()} />);
    expect(expandedOf("a")).toBe("false");
  });

  it("a list with no openKeys hands out no trigger (tsc)", () => {
    function Probe() {
      const fold = useRowFold({
        items: NONE,
        getKey: (s) => s,
        openKeys: undefined,
      });
      // @ts-expect-error — no disclosures, no trigger.
      void fold.disclosure;
      return null;
    }
    render(<Probe />);
  });
});

describe("RowFoldColumn", () => {
  function Tree({ items, open }: { items: string[]; open: string[] }) {
    return (
      <RowFoldColumn
        items={items}
        getKey={(s) => s}
        openKeys={new Set(open)}
        gap="none"
      >
        {(item, { disclosure }) => (
          <button type="button" {...disclosure(item)}>
            {item}
          </button>
        )}
      </RowFoldColumn>
    );
  }
  const expandedOf = (key: string) =>
    row(key)!.querySelector("button")!.getAttribute("aria-expanded");

  it("draws each row in its fold box, its trigger read from the open set", () => {
    render(<Tree items={collapsed} open={[]} />);
    expect(drawn()).toEqual(collapsed);
    expect(host()).not.toBeNull();
    expect(expandedOf("a")).toBe("false");
  });

  it("keeps the hidden rows drawn, inert, until the fold ends", () => {
    const { rerender } = render(<Tree items={expanded} open={["a"]} />);
    expect(expandedOf("a")).toBe("true");
    rerender(<Tree items={collapsed} open={[]} />);
    expect(drawn()).toEqual(expanded);
    expect(row("a1")!.hasAttribute("inert")).toBe(true);
    expect(expandedOf("a")).toBe("false");
    nextFrame();
    act(() => clock().onfinish!());
    expect(drawn()).toEqual(collapsed);
  });
});
