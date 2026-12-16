import { describe, it, expect, afterEach, vi } from "vitest";
import { useState } from "react";
import { act, cleanup, render } from "@testing-library/react";
import {
  railCellFaultSink,
  railCellProps,
  useIconRail,
  type RailCellFault,
} from "../components/sidebar-rail-cell";

/**
 * The browser's after-layout phase, which jsdom has not (there, every read
 * runs at once, where it is queued): a frame runs its queued reads, then the
 * writes they returned, then — a pass later — the reads those queued.
 * Without it a read can never see another read's write still pending, which
 * is the order this file is about.
 */
const phase = vi.hoisted(() => {
  type Read = () => void | (() => void);
  let pending: Read[] = [];
  return {
    queue(read: Read) {
      pending.push(read);
      return () => {
        pending = pending.filter((r) => r !== read);
      };
    },
    frame() {
      for (let pass = 0; pending.length > 0; pass++) {
        if (pass > 10) throw new Error("the phase does not settle");
        const batch = pending;
        pending = [];
        const writes: (() => void)[] = [];
        for (const read of batch) {
          const write = read();
          if (write) writes.push(write);
        }
        for (const write of writes) write();
      }
    },
    reset() {
      pending = [];
    },
  };
});

vi.mock(
  "@plugins/primitives/plugins/dom/plugins/after-layout/web",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    afterLayout: (read: () => void | (() => void)) => phase.queue(read),
    watchMutations: (
      target: Node,
      init: MutationObserverInit,
      onChange: (changes: readonly MutationRecord[]) => void | (() => void),
    ) => {
      const observer = new MutationObserver((records) => {
        phase.queue(() => onChange(records));
      });
      observer.observe(target, init);
      return () => observer.disconnect();
    },
  }),
);

afterEach(() => {
  cleanup();
  phase.reset();
  vi.restoreAllMocks();
  railCellFaultSink.register(null);
});

/** A resting rail, 47px wide (its inline width, which the axis reads). */
function Rail({ children }: { children: React.ReactNode }) {
  const [rail, setRail] = useState<HTMLDivElement | null>(null);
  useIconRail(rail, true);
  return (
    <div ref={setRail} data-testid="rail" style={{ width: 47 }}>
      {children}
    </div>
  );
}

/**
 * jsdom lays nothing out, so the rail's geometry is stubbed as the browser
 * draws it: a 32px cell centred in its holder — and, in a box not sorted yet
 * (a flex row, its label still laid out), at the row's start, 7.5px off the
 * axis. `moved` draws every cell at the start, sorted or not (a cell moved
 * by its own transform).
 */
function stubRailGeometry({ moved = false } = {}) {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      const rect = (left: number, width: number) =>
        ({ left, width, height: 32, top: 0 }) as DOMRect;
      if (this.getAttribute("data-rail-cell") === "glyph") {
        const box = this.parentElement;
        const sorted =
          box?.getAttribute("data-testid") === "rail" ||
          box?.hasAttribute("data-rail-holds") === true;
        return rect(sorted && !moved ? 7.5 : 0, 32);
      }
      return rect(0, 47);
    },
  );
}

function collectFaults(): RailCellFault[] {
  const faults: RailCellFault[] = [];
  railCellFaultSink.register((f) => faults.push(f));
  return faults;
}

/** A sidebar whose footer mounts later (Mail's, once its address is read). */
function Sidebar() {
  const [footer, setFooter] = useState(false);
  return (
    <Rail>
      <span {...railCellProps}>x</span>
      <button data-testid="show" onClick={() => setFooter(true)} />
      {footer ? (
        <div data-testid="footer">
          <span {...railCellProps}>D</span>
          <span>demo@equin.example</span>
        </div>
      ) : null}
    </Rail>
  );
}

/** Mounts the footer, lets the mutation watch deliver, runs the frame. */
async function showFooter(getByTestId: (id: string) => HTMLElement) {
  await act(async () => getByTestId("show").click());
  phase.frame();
}

describe("useIconRail's guard", () => {
  it("never judges a box mounted under a resting rail before it is sorted", async () => {
    // report-1797457749-07ku7w: the footer, read in the same batch as the
    // sort but before its write, sat -7.5px off the axis.
    stubRailGeometry();
    const faults = collectFaults();
    const { getByTestId } = render(<Sidebar />);
    phase.frame();
    await showFooter(getByTestId);
    expect(getByTestId("footer").hasAttribute("data-rail-holds")).toBe(true);
    expect(faults).toEqual([]);
  });

  it("sorts again what a write of the sort's own batch mounted, before guarding", async () => {
    // A commit in the batch where the sort wrote (a windowed list mounting
    // its rows) adds boxes the sort never saw.
    stubRailGeometry();
    const faults = collectFaults();
    const { getByTestId } = render(<Sidebar />);
    phase.frame();
    await act(async () => getByTestId("show").click());
    const rail = getByTestId("rail");
    phase.queue(() => () => {
      const late = document.createElement("div");
      late.innerHTML = `<span data-rail-cell="glyph">L</span><span>label</span>`;
      rail.appendChild(late);
    });
    phase.frame();
    expect(faults).toEqual([]);
  });

  it("files a cell the sorted rail still draws off its axis", async () => {
    stubRailGeometry({ moved: true });
    const faults = collectFaults();
    const { getByTestId } = render(<Sidebar />);
    phase.frame();
    await showFooter(getByTestId);
    expect(faults.map((f) => [f.cause, f.offPx])).toEqual([["off-axis", -7.5]]);
  });
});
