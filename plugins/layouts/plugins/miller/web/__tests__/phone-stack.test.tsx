import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";

import {
  PluginProvider,
  type LoadedPlugin,
} from "@plugins/framework/plugins/web-sdk/core";
import { PHONE_QUERY } from "@plugins/primitives/plugins/dom/plugins/input-mode/core";
import {
  Pane,
  PaneChrome,
  SurfaceChromeContext,
  useSyncPaneRegistry,
  type PaneStore,
} from "@plugins/primitives/plugins/pane/web";
import {
  createTestSurfaceStore,
  TestSurface,
} from "@plugins/primitives/plugins/pane/web/testing";
import { defineApp, defineRoute } from "@plugins/primitives/plugins/pane/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { MillerColumns } from "../components/miller-columns";

// On a phone Miller columns are a stack: one pane at a time, its header led by
// a Back named after the pane it returns to — in place of the sidebar toggle,
// which stays on the stack's root. A desktop keeps its columns.

const app = defineApp({
  id: "stack-app",
  name: "Stack",
  basePath: "/stack",
  icon: symbol("science"),
});

const listRoute = defineRoute({ id: "stack-list", segment: "list" });
const listPane = Pane.define({
  route: listRoute,
  app,
  title: "Tasks",
  component: () => (
    <PaneChrome pane={listPane} layout="fill">
      list body
    </PaneChrome>
  ),
});
const detailPane = Pane.define({
  route: defineRoute({
    id: "stack-detail",
    segment: "t/:id",
    parent: listRoute,
  }),
  app,
  title: { useText: (p) => `Task ${p.id}` },
  useResolve: false,
  component: () => (
    <PaneChrome pane={detailPane} layout="fill">
      detail body
    </PaneChrome>
  ),
});

// A pane whose resource is gone: the resolve guard's Not Found header.
const missingPane = Pane.define({
  route: defineRoute({
    id: "stack-missing",
    segment: "gone/:id",
    parent: listRoute,
  }),
  app,
  title: "Gone",
  useResolve: () => ({ status: "missing" as const }),
  component: () => (
    <PaneChrome pane={missingPane} layout="fill">
      never
    </PaneChrome>
  ),
});

const plugins = [
  {
    id: "miller-phone-stack-test",
    description: "phone stack fixture",
    contributions: [
      Pane.Register({ pane: listPane }),
      Pane.Register({ pane: detailPane }),
      Pane.Register({ pane: missingPane }),
    ],
  } as unknown as LoadedPlugin,
];

function RegistrySync() {
  useSyncPaneRegistry();
  return null;
}

const realMatchMedia = window.matchMedia;
function asPhone(phone: boolean) {
  vi.spyOn(window, "matchMedia").mockImplementation((query: string) => ({
    ...realMatchMedia(query),
    matches: phone && query === PHONE_QUERY,
  }));
}

const surfaceChrome = {
  contentOwnsTopChrome: true,
  leadingControl: <button type="button">Toggle sidebar</button>,
};

let store: PaneStore;

beforeAll(() => {
  render(
    <PluginProvider plugins={plugins}>
      <RegistrySync />
    </PluginProvider>,
  );
  cleanup();
});

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  store = createTestSurfaceStore({ live: false });
  store.setBasePath("/stack");
  store.restoreRoute([
    { paneId: "stack-list", params: {} },
    { paneId: "stack-detail", params: { id: "7" } },
  ]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderColumns() {
  return render(
    <TestSurface store={store} plugins={plugins} basePath="/stack">
      <SurfaceChromeContext.Provider value={surfaceChrome}>
        <MillerColumns />
      </SurfaceChromeContext.Provider>
    </TestSurface>,
  );
}

describe("Miller columns on a phone", () => {
  it("shows the leaf alone, Back named after its parent, no sidebar toggle", () => {
    asPhone(true);
    renderColumns();
    expect(screen.getByText("detail body")).toBeTruthy();
    expect(screen.queryByText("list body")).toBeNull();
    expect(screen.getByRole("button", { name: "Back to Tasks" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Toggle sidebar" })).toBeNull();
  });

  it("Back goes to the parent, whose header has the sidebar toggle again", () => {
    asPhone(true);
    renderColumns();
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Back to Tasks" }));
    });
    expect(store.getRoute().map((s) => s.paneId)).toEqual(["stack-list"]);
    expect(screen.getByText("list body")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Toggle sidebar" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Back/ })).toBeNull();
  });

  it("keeps both columns on a desktop, with no Back", () => {
    asPhone(false);
    renderColumns();
    expect(screen.getByText("list body")).toBeTruthy();
    expect(screen.getByText("detail body")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Back/ })).toBeNull();
  });

  it("a pane that is not found still leads with Back named after its parent", () => {
    asPhone(true);
    store.restoreRoute([
      { paneId: "stack-list", params: {} },
      { paneId: "stack-missing", params: { id: "9" } },
    ]);
    renderColumns();
    expect(screen.getByText("Not Found")).toBeTruthy();
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Back to Tasks" }));
    });
    expect(store.getRoute().map((s) => s.paneId)).toEqual(["stack-list"]);
  });

  it("a pane that is not found at the route's head leads with Back to its declared parent", () => {
    asPhone(true);
    store.restoreRoute([{ paneId: "stack-missing", params: { id: "9" } }]);
    renderColumns();
    expect(screen.getByText("Not Found")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Back to Tasks" })).toBeTruthy();
  });
});
