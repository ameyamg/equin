import { describe, it, expect, afterEach } from "vitest";
import { useState } from "react";
import { cleanup, render } from "@testing-library/react";
import {
  railCellProps,
  railEmptyProps,
  railSpaceProps,
  regionWithoutCell,
  SidebarRailRegion,
  useIconRail,
} from "../components/sidebar-rail-cell";

afterEach(cleanup);

/** A rail whose boxes `useIconRail` sorts, as the app sidebar's does. */
function Rail({ children }: { children: React.ReactNode }) {
  const [rail, setRail] = useState<HTMLDivElement | null>(null);
  useIconRail(rail, false);
  return (
    <div ref={setRail} data-testid="rail">
      {children}
    </div>
  );
}

describe("useIconRail", () => {
  it("a rail-only mark beside a full form: its box holds, the full form is off", () => {
    // Loading's rail form: a hidden cell (drawn by the rail's cell rule
    // alone) beside the words or skeleton.
    const { getByTestId } = render(
      <Rail>
        <div data-testid="region">
          <span aria-hidden {...railCellProps} className="hidden">
            <svg />
          </span>
          <div data-testid="full">
            <span>Loading…</span>
          </div>
        </div>
      </Rail>,
    );
    expect(getByTestId("region").hasAttribute("data-rail-holds")).toBe(true);
    expect(getByTestId("full").hasAttribute("data-rail-off")).toBe(true);
  });

  it("a region with no cell yet but a paging sentinel stays laid out", () => {
    // A section whose rows are not read yet holds only its footer's
    // sentinel: laid out (a holder), so it can come into view and read.
    const { getByTestId } = render(
      <Rail>
        <div data-testid="section">
          <div data-testid="head">Section</div>
          <div data-testid="body">
            <div data-testid="sentinel" {...railSpaceProps} />
          </div>
        </div>
      </Rail>,
    );
    expect(getByTestId("section").hasAttribute("data-rail-holds")).toBe(true);
    expect(getByTestId("body").hasAttribute("data-rail-holds")).toBe(true);
    expect(getByTestId("head").hasAttribute("data-rail-off")).toBe(true);
    expect(getByTestId("sentinel").hasAttribute("data-rail-off")).toBe(false);
  });

  it("a region with neither a cell nor a space is off", () => {
    const { getByTestId } = render(
      <Rail>
        <div data-testid="empty">
          <span>Nothing here</span>
        </div>
        <span {...railCellProps}>x</span>
      </Rail>,
    );
    expect(getByTestId("empty").hasAttribute("data-rail-off")).toBe(true);
  });

  it("a region declared rail none is off as a whole, its cells included", () => {
    const { getByTestId } = render(
      <Rail>
        <SidebarRailRegion rail="none" title="Hidden">
          <div data-testid="row">
            <span {...railCellProps}>x</span>
          </div>
        </SidebarRailRegion>
        <span {...railCellProps}>y</span>
      </Rail>,
    );
    const region = getByTestId("row").parentElement!;
    expect(region.hasAttribute("data-rail-off")).toBe(true);
    expect(getByTestId("row").hasAttribute("data-rail-holds")).toBe(false);
  });
});

describe("regionWithoutCell", () => {
  function railOf(children: React.ReactNode) {
    const { getByTestId } = render(<div data-testid="rail">{children}</div>);
    return getByTestId("rail");
  }

  it("files a cells region that draws words and no cell", () => {
    const rail = railOf(
      <SidebarRailRegion rail="cells" title="Broken">
        <div data-testid="first">Loading…</div>
      </SidebarRailRegion>,
    );
    const fault = regionWithoutCell(rail, new WeakSet());
    expect(fault?.cause).toBe("no-cell");
    expect(fault?.element).toBe(rail.querySelector("[data-testid=first]"));
    expect(fault?.cause === "no-cell" && fault.region).toBe("Broken");
  });

  it("a loading region (its spinner cell) is no fault", () => {
    const rail = railOf(
      <SidebarRailRegion rail="cells" title="Loading">
        <div>
          <span {...railCellProps} className="hidden" />
          <span>Loading…</span>
        </div>
      </SidebarRailRegion>,
    );
    expect(regionWithoutCell(rail, new WeakSet())).toBeNull();
  });

  it("a known-empty list, rows not read yet, or nothing drawn is no fault", () => {
    const rail = railOf(
      <>
        <SidebarRailRegion rail="cells" title="Empty">
          <div>
            <span hidden {...railEmptyProps} />
            <span>No places</span>
          </div>
        </SidebarRailRegion>
        <SidebarRailRegion rail="cells" title="Paging">
          <div {...railSpaceProps} />
        </SidebarRailRegion>
        <SidebarRailRegion rail="cells" title="Nothing">
          {null}
        </SidebarRailRegion>
        <SidebarRailRegion rail="none" title="Words">
          <div>Words only</div>
        </SidebarRailRegion>
      </>,
    );
    expect(regionWithoutCell(rail, new WeakSet())).toBeNull();
  });

  it("a region filed already does not hide the next one", () => {
    const rail = railOf(
      <>
        <SidebarRailRegion rail="cells" title="A">
          <div>a</div>
        </SidebarRailRegion>
        <SidebarRailRegion rail="cells" title="B">
          <div>b</div>
        </SidebarRailRegion>
      </>,
    );
    const filed = new WeakSet<Element>();
    const first = regionWithoutCell(rail, filed);
    filed.add(first!.element);
    const second = regionWithoutCell(rail, filed);
    expect(second?.cause === "no-cell" && second.region).toBe("B");
  });
});
