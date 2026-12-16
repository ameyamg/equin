import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";

import type { LoadedPlugin } from "@plugins/framework/plugins/web-sdk/core";
import {
  Pane,
  PaneChrome,
  type PaneStore,
} from "@plugins/primitives/plugins/pane/web";
import { defineApp, defineRoute } from "@plugins/primitives/plugins/pane/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { paneHeaderContributions } from "../header-slot";
import { PaneLayoutContext } from "../maximize-context";
import { SurfaceChromeContext } from "../surface-chrome-context";
import { useReservesFloatingBar } from "../reserves-floating-bar";
import { Pane as PaneSlots } from "../slots";
import { createTestSurfaceStore, TestSurface } from "../testing";

// Every pane's header stands on ONE pane edge whatever its body is, and every
// pane root publishes that edge as `--pane-inset`. jsdom resolves no custom
// properties and no container queries, so what is pinned is the mechanism: one
// header class for every body, the root's publication, the floating-bar
// reserve, and the header and title `data-part`s. (A `fill` body's own floor,
// the theme's content inset, is stylesheet: `surface-parts`' `parts.css`.)

const panePlugin = {
  id: "primitives.pane",
  description: "pane",
  contributions: paneHeaderContributions,
  slots: PaneSlots,
} as unknown as LoadedPlugin;

const app = defineApp({
  id: "inset",
  name: "Inset",
  basePath: "/inset",
  icon: symbol("science"),
});
const pane = Pane.define({
  route: defineRoute({ id: "inset-pane", segment: "" }),
  app,
  appIndex: true,
  component: () => null,
  title: "Inset title",
});
const hostPlugin = {
  id: "inset.host",
  description: "host",
  contributions: [Pane.Register({ pane })],
  slots: { pane },
} as unknown as LoadedPlugin;

const EDGE = "[--pane-inset:var(--document-pad-x)] part-owed-floor";
const BODIES = [
  { layout: "fill" },
  { layout: "flow" },
  { layout: "page" },
  { header: "card" },
] as const;
type Body = (typeof BODIES)[number];

let store: PaneStore;

function chrome(body: Body, children: ReactNode): ReactNode {
  // One call per kind of body: `PaneChrome` has one signature for each.
  return "layout" in body ? (
    <PaneChrome pane={pane} layout={body.layout}>
      {children}
    </PaneChrome>
  ) : (
    <PaneChrome pane={pane} header="card">
      {children}
    </PaneChrome>
  );
}

function mount(
  body: Body = { layout: "fill" },
  wrap: (node: ReactNode) => ReactNode = (n) => n,
) {
  return render(
    <TestSurface
      store={store}
      plugins={[panePlugin, hostPlugin]}
      basePath={app.basePath}
    >
      {wrap(chrome(body, "body"))}
    </TestSurface>,
  );
}

function part(container: HTMLElement, name: string): HTMLElement {
  const el = container.querySelector<HTMLElement>(`[data-part="${name}"]`);
  if (el === null) throw new Error(`no [data-part="${name}"]`);
  return el;
}

/** The PaneChrome root: the nearest ancestor of the header that holds the body. */
function root(container: HTMLElement): HTMLElement {
  let el: HTMLElement | null = part(container, "pane.header");
  while (el && !(el.textContent ?? "").includes("body")) el = el.parentElement;
  if (el === null) throw new Error("no pane root");
  return el;
}

/** The header as the surface's top-right bar: it reserves the floating bar. */
function atTopRight(node: ReactNode): ReactNode {
  return (
    <SurfaceChromeContext.Provider value={{ contentOwnsTopChrome: true }}>
      <PaneLayoutContext.Provider
        value={{ onDoubleClickHeader: () => {}, atSurfaceEnd: true }}
      >
        {node}
      </PaneLayoutContext.Provider>
    </SurfaceChromeContext.Provider>
  );
}

describe("PaneChrome pane edge", () => {
  beforeEach(() => {
    store = createTestSurfaceStore({ live: false });
  });
  afterEach(cleanup);

  it("marks the header and the title with their data-parts", () => {
    const { container } = mount();
    const title = part(container, "pane.title");
    expect(title.textContent).toBe("Inset title");
    expect(part(container, "pane.header").contains(title)).toBe(true);
  });

  it("gives every bar header the same classes, whatever its body", () => {
    const classes = BODIES.filter((b) => "layout" in b).map((body) => {
      const { container } = mount(body);
      const header = part(container, "pane.header").className;
      cleanup();
      return header;
    });
    expect(classes[0]).toContain("px-chrome-pane");
    expect(new Set(classes).size).toBe(1);
  });

  it("every pane root publishes the pane edge as its bands' floor, and is no container", () => {
    for (const body of BODIES) {
      const { container } = mount(body);
      expect(root(container).className).toContain(EDGE);
      expect(root(container).className).not.toContain("container-type");
      cleanup();
    }
  });

  it("keeps the floating-bar reserve on a header that holds it", () => {
    const { container } = mount({ layout: "fill" }, atTopRight);
    const header = part(container, "pane.header");
    expect(header.className).toContain("pr-floating-bar-pane");
    expect(header.className).toContain("anchor-floating-bar-band");
  });

  it("takes the surface's top chrome for its body: no bar inside reserves the floating bar", () => {
    function Probe() {
      return (
        <span data-testid="probe">{String(useReservesFloatingBar())}</span>
      );
    }
    const { getByTestId } = render(
      <TestSurface
        store={store}
        plugins={[panePlugin, hostPlugin]}
        basePath={app.basePath}
      >
        {atTopRight(
          <>
            <span data-testid="outside">
              {/* A bar beside the header (none above it) still would. */}
              <Probe />
            </span>
            <PaneChrome pane={pane} layout="fill">
              <Probe />
            </PaneChrome>
          </>,
        )}
      </TestSurface>,
    );
    expect(getByTestId("outside").textContent).toBe("true");
    const header = part(document.body, "pane.header");
    expect(header.className).toContain("anchor-floating-bar-band");
    const inBody = [...document.querySelectorAll('[data-testid="probe"]')].at(
      -1,
    );
    expect(inBody?.textContent).toBe("false");
  });

  it("no pane opens a region of its own: the body's inset is the part's", () => {
    for (const body of BODIES) {
      const { container } = mount(body);
      expect(container.querySelector('[class*="part-inset-"]')).toBeNull();
      cleanup();
    }
  });

  it("a card header keeps its own row inset", () => {
    const { container } = mount({ header: "card" });
    expect(part(container, "pane.header").className).toContain(
      "px-chrome-pane-card",
    );
  });
});
