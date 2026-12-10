import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

import type { LoadedPlugin } from "@plugins/framework/plugins/web-sdk/core";
import {
  type AnyPane,
  Pane,
  type PaneStore,
  useIndexMatch,
  usePaneMatch,
} from "@plugins/primitives/plugins/pane/web";
import { defineApp, defineRoute } from "@plugins/primitives/plugins/pane/core";
import { computeOpen } from "../pane";
import { createTestSurfaceStore, TestSurface } from "../testing";
import { symbol } from "@plugins/ui/plugins/icons/core";

// `appIndex` is a boolean, not a path: which app a pane is the index OF comes
// from the `app` it already declares. This suite pins what that buys — the
// resolution itself, the claim a pane can no longer make about someone else's
// app, and the two invariants that used to fail silently (an index pane with a
// URL of its own, and two index panes for one app).

const appA = defineApp({
  id: "ai-a",
  name: "App index A",
  basePath: "/app",
  icon: symbol("science"),
});
const appB = defineApp({
  id: "ai-b",
  name: "App index B",
  basePath: "/other",
  icon: symbol("science"),
});

function plugin(id: string, panes: AnyPane[]) {
  return {
    id,
    description: "app-index test fixture",
    contributions: panes.map((pane) => Pane.Register({ pane })),
  } as unknown as LoadedPlugin;
}

/** Prints the id of whichever pane the surface's bare root resolves to. */
function IndexProbe({ basePath }: { basePath: string }) {
  const id = useIndexMatch(basePath)?.panes[0]?.pane.id ?? "none";
  return <div data-testid="index">{id}</div>;
}

/** Prints the surface's matched pane ids, left to right. */
function MatchProbe() {
  const ids = usePaneMatch()?.panes.map((e) => e.pane.id) ?? [];
  return <div data-testid="match">{ids.join(",")}</div>;
}

let store: PaneStore;

beforeEach(() => {
  store = createTestSurfaceStore({ live: false });
});

afterEach(cleanup);

describe("appIndex", () => {
  it("resolves the index pane from its own app's basePath", () => {
    const indexRoute = defineRoute({ id: "ai-index-a", segment: "" });
    const indexPane = Pane.define({
      route: indexRoute,
      app: appA,
      appIndex: true,
      component: () => null,
    });

    const view = render(
      <TestSurface
        store={store}
        basePath="/app"
        plugins={[plugin("ai-p1", [indexPane])]}
      >
        <IndexProbe basePath="/app" />
      </TestSurface>,
    );

    expect(view.getByTestId("index").textContent).toBe("ai-index-a");
  });

  it("is not the index of an app it does not belong to", () => {
    // A pane whose home is app A cannot claim app B's bare root — it names no
    // path, so there is nothing to point at the wrong app.
    const indexRoute = defineRoute({ id: "ai-index-b", segment: "" });
    const indexPane = Pane.define({
      route: indexRoute,
      app: appA,
      appIndex: true,
      component: () => null,
    });

    const view = render(
      <TestSurface
        store={store}
        basePath={appB.basePath}
        plugins={[plugin("ai-p2", [indexPane])]}
      >
        <IndexProbe basePath={appB.basePath} />
      </TestSurface>,
    );

    expect(view.getByTestId("index").textContent).toBe("none");
  });

  it("rejects an index pane that owns a URL segment", () => {
    const badRoute = defineRoute({
      id: "ai-index-segmented",
      segment: "somewhere",
    });
    const bad = Pane.define({
      route: badRoute,
      app: appA,
      // This combination is now a TYPE error: `appIndex` is only offered on a
      // segment-less route. The runtime assertion below is kept as defence for
      // the untyped `AnyPane` path, so the case still has to be constructed.
      // @ts-expect-error appIndex is `never` on a route that owns a segment
      appIndex: true,
      component: () => null,
    });

    expect(() =>
      render(
        <TestSurface
          store={store}
          basePath="/app"
          plugins={[plugin("ai-p3", [bad])]}
        >
          <IndexProbe basePath="/app" />
        </TestSurface>,
      ),
    ).toThrow(/cannot have a segment of its own/);
  });

  it("rejects a second index pane for the same app", () => {
    const firstRoute = defineRoute({ id: "ai-index-first", segment: "" });
    const first = Pane.define({
      route: firstRoute,
      app: appA,
      appIndex: true,
      component: () => null,
    });
    const secondRoute = defineRoute({ id: "ai-index-second", segment: "" });
    const second = Pane.define({
      route: secondRoute,
      app: appA,
      appIndex: true,
      component: () => null,
    });

    expect(() =>
      render(
        <TestSurface
          store={store}
          basePath="/app"
          plugins={[plugin("ai-p4", [first, second])]}
        >
          <IndexProbe basePath="/app" />
        </TestSurface>,
      ),
    ).toThrow(/Pane index collision/);
  });
});

describe("an index pane is never a route slot", () => {
  // It has no URL part of its own: as a slot it would be a column the URL does
  // not name, gone on reload (the agent manager's Prototypes column was one).
  const index = Pane.define({
    route: defineRoute({ id: "nis-index", segment: "" }),
    app: appA,
    appIndex: true,
    component: () => null,
  });
  const childRoute = defineRoute({
    id: "nis-child",
    segment: "item/:id",
    parent: defineRoute({ id: "nis-index", segment: "" }),
  });
  const child = Pane.define({
    route: childRoute,
    app: appA,
    useResolve: false,
    component: () => null,
  });
  const other = Pane.define({
    route: defineRoute({ id: "nis-other", segment: "other" }),
    app: appA,
    component: () => null,
  });

  for (const mode of ["push", "swap", "append"] as const) {
    it(`refuses a "${mode}" open (only "root")`, () => {
      store.restoreRoute([{ paneId: "nis-other", params: {} }]);
      const route = store.getRoute();
      expect(() =>
        computeOpen(route, route[0]!.instanceId, index._internal, {}, { mode }),
      ).toThrow(/index pane: it has no URL part of its own/);
    });
  }

  it("opens at the root as the app's bare root (the empty route)", () => {
    store.restoreRoute([{ paneId: "nis-other", params: {} }]);
    const next = computeOpen(
      store.getRoute(),
      undefined,
      index._internal,
      {},
      {
        mode: "root",
      },
    );
    expect(next.route).toEqual([]);
    expect(next.landing?.pane).toBe(index._internal);
  });

  it("is skipped as the declared ancestor of a from-scratch open", () => {
    render(
      <TestSurface
        store={store}
        basePath="/app"
        plugins={[plugin("nis-p", [index, child, other])]}
      >
        <MatchProbe />
      </TestSurface>,
    );
    const next = computeOpen(
      store.getRoute(),
      undefined,
      child._internal,
      { id: "x" },
      { mode: "root" },
    );
    expect(next.route.map((s) => s.paneId)).toEqual(["nis-child"]);
    expect(store.routeUrl(next.route)).toBe("/app/item/x");
  });
});

describe("peek", () => {
  // One fixture for the block: the registry is rebuilt from each render's
  // plugins, so the three cases share these panes.
  const index = Pane.define({
    route: defineRoute({ id: "cmp-index", segment: "" }),
    app: appA,
    appIndex: true,
    component: () => null,
  });
  const peek = Pane.define({
    route: defineRoute({ id: "cmp-preview", segment: "cmp-preview/:id" }),
    app: appA,
    peek: true,
    useResolve: false,
    component: () => null,
  });
  const plain = Pane.define({
    route: defineRoute({ id: "cmp-plain", segment: "cmp-plain/:id" }),
    app: appA,
    useResolve: false,
    component: () => null,
  });
  const fixture = (): AnyPane[] => [index, peek, plain];

  function renderMatch(panes: AnyPane[], id: string) {
    return render(
      <TestSurface
        store={store}
        basePath="/app"
        plugins={[plugin(`cmp-${id}`, panes)]}
      >
        <MatchProbe />
      </TestSurface>,
    );
  }

  it("keeps the index pane beside a peek at the route's head", () => {
    const panes = fixture();
    store.restoreRoute([{ paneId: "cmp-preview", params: { id: "1" } }]);
    const view = renderMatch(panes, "head");
    expect(view.getByTestId("match").textContent).toBe("cmp-index,cmp-preview");
  });

  it("leaves a peek deeper in the route alone", () => {
    const panes = fixture();
    store.restoreRoute([
      { paneId: "cmp-plain", params: { id: "1" } },
      { paneId: "cmp-preview", params: { id: "2" } },
    ]);
    const view = renderMatch(panes, "deep");
    expect(view.getByTestId("match").textContent).toBe("cmp-plain,cmp-preview");
  });

  it("does not add the index beside an ordinary pane", () => {
    const panes = fixture();
    store.restoreRoute([{ paneId: "cmp-plain", params: { id: "1" } }]);
    const view = renderMatch(panes, "plain");
    expect(view.getByTestId("match").textContent).toBe("cmp-plain");
  });
});

describe("pinned", () => {
  // Mail's shape: the list is the index, pinned; a thread and a file open
  // beside it as ordinary panes, neither declaring anything about the list.
  const appPin = defineApp({
    id: "ai-pin",
    name: "App index pinned",
    basePath: "/pin",
    icon: symbol("science"),
  });
  const list = Pane.define({
    route: defineRoute({ id: "pin-list", segment: "" }),
    app: appPin,
    appIndex: true,
    pinned: true,
    component: () => null,
  });
  const thread = Pane.define({
    route: defineRoute({ id: "pin-thread", segment: "thread/:id" }),
    app: appPin,
    useResolve: false,
    component: () => null,
  });
  const file = Pane.define({
    route: defineRoute({ id: "pin-file", segment: "file/:id" }),
    app: appPin,
    useResolve: false,
    component: () => null,
  });

  function renderMatch(id: string) {
    return render(
      <TestSurface
        store={store}
        basePath="/pin"
        plugins={[plugin(`pin-${id}`, [list, thread, file])]}
      >
        <MatchProbe />
      </TestSurface>,
    );
  }

  const slot = (paneId: string) => {
    const s = store.getRoute().find((x) => x.paneId === paneId);
    if (s === undefined) throw new Error(`${paneId} is not in the route`);
    return s;
  };

  it("keeps the list beside any pane at the route's head", () => {
    store.restoreRoute([{ paneId: "pin-file", params: { id: "f" } }]);
    const view = renderMatch("head");
    expect(view.getByTestId("match").textContent).toBe("pin-list,pin-file");
  });

  it("an ⌥-close of the head removes only it: the list stays", () => {
    store.restoreRoute([
      { paneId: "pin-thread", params: { id: "t" } },
      { paneId: "pin-file", params: { id: "f" } },
    ]);
    const view = renderMatch("alt-close");
    expect(view.getByTestId("match").textContent).toBe(
      "pin-list,pin-thread,pin-file",
    );
    act(() =>
      store.close(thread._internal, slot("pin-thread").instanceId, {
        keepOthers: true,
      }),
    );
    expect(view.getByTestId("match").textContent).toBe("pin-list,pin-file");
  });

  it("a plain close of the head returns to the list alone", () => {
    store.restoreRoute([{ paneId: "pin-thread", params: { id: "t" } }]);
    const view = renderMatch("close");
    act(() =>
      store.close(thread._internal, slot("pin-thread").instanceId, {
        keepOthers: false,
      }),
    );
    expect(store.getRoute()).toEqual([]);
    expect(view.getByTestId("match").textContent).toBe("pin-list");
  });

  it("refuses pinned on a pane that is not its app's index", () => {
    expect(() =>
      Pane.define({
        route: defineRoute({ id: "pin-bad", segment: "bad/:id" }),
        app: appPin,
        // @ts-expect-error pinned is an index pane's declaration
        pinned: true,
        component: () => null,
      }),
    ).toThrow(/pinned is an index pane's declaration/);
  });
});

describe("index column (columnOf)", () => {
  // The agent manager's shape: Home is the index; a task chip on it opens the
  // task beside it, so Home becomes its column (`home`) for as long as
  // something stands beside it.
  const appCol = defineApp({
    id: "ai-col",
    name: "App index column",
    basePath: "/col",
    icon: symbol("science"),
  });
  const index = Pane.define({
    route: defineRoute({ id: "col-index", segment: "" }),
    app: appCol,
    appIndex: true,
    component: () => null,
  });
  const column = Pane.define({
    route: defineRoute({ id: "col-column", segment: "home" }),
    app: appCol,
    columnOf: index,
    component: () => null,
  });
  const itemRoot = defineRoute({ id: "col-items", segment: "items" });
  const item = Pane.define({
    route: defineRoute({
      id: "col-item",
      segment: "item/:id",
      parent: itemRoot,
    }),
    app: appCol,
    useResolve: false,
    component: () => null,
  });
  const peek = Pane.define({
    route: defineRoute({ id: "col-peek", segment: "col-peek/:id" }),
    app: appCol,
    peek: true,
    useResolve: false,
    component: () => null,
  });

  /** Renders the surface and returns the index pane's instance id. */
  function mountIndex(panes: AnyPane[]): number {
    function Probe() {
      const id = useIndexMatch("/col")?.panes[0]?.instanceId ?? -1;
      return <div data-testid="index-instance">{id}</div>;
    }
    const view = render(
      <TestSurface
        store={store}
        basePath="/col"
        plugins={[plugin("col-p", panes)]}
      >
        <Probe />
      </TestSurface>,
    );
    const instanceId = Number(view.getByTestId("index-instance").textContent);
    expect(instanceId).toBeGreaterThanOrEqual(0);
    return instanceId;
  }

  it("a push from the index at the bare root opens beside its column", () => {
    const indexId = mountIndex([index, column, item, peek]);
    const next = computeOpen(
      store.getRoute(),
      indexId,
      item._internal,
      { id: "x" },
      {
        mode: "push",
      },
    );
    expect(next.route.map((s) => s.paneId)).toEqual(["col-column", "col-item"]);
    expect(store.routeUrl(next.route)).toBe("/col/home/item/x");
  });

  it("an ⌥-insert from the index lands beside its column too", () => {
    const indexId = mountIndex([index, column, item, peek]);
    const next = computeOpen(
      store.getRoute(),
      indexId,
      item._internal,
      { id: "x" },
      {
        mode: "push",
        insert: true,
      },
    );
    expect(next.route.map((s) => s.paneId)).toEqual(["col-column", "col-item"]);
  });

  it("a peek from the index keeps standing beside it with no URL part", () => {
    const indexId = mountIndex([index, column, item, peek]);
    const next = computeOpen(
      store.getRoute(),
      indexId,
      peek._internal,
      { id: "x" },
      {
        mode: "push",
      },
    );
    expect(next.route.map((s) => s.paneId)).toEqual(["col-peek"]);
  });

  it("a root open from the index still replaces it", () => {
    const indexId = mountIndex([index, column, item, peek]);
    const next = computeOpen(
      store.getRoute(),
      indexId,
      item._internal,
      { id: "x" },
      {
        mode: "root",
      },
    );
    expect(next.route.map((s) => s.paneId)).toEqual(["col-item"]);
  });

  it("the column left alone is the bare root", () => {
    const indexId = mountIndex([index, column, item, peek]);
    const next = computeOpen(
      store.getRoute(),
      indexId,
      item._internal,
      { id: "x" },
      {
        mode: "push",
      },
    );
    act(() => store.setRoute(next.route));
    expect(store.getRoute().map((s) => s.paneId)).toEqual([
      "col-column",
      "col-item",
    ]);
    act(() => store.setRoute(next.route.slice(0, 1)));
    expect(store.getRoute()).toEqual([]);
  });

  it("an index without a column is replaced by a push, as before", () => {
    const indexId = mountIndex([index, item]);
    const next = computeOpen(
      store.getRoute(),
      indexId,
      item._internal,
      { id: "x" },
      {
        mode: "push",
      },
    );
    expect(next.route.map((s) => s.paneId)).toEqual(["col-item"]);
  });

  it("refuses a column with params of its own", () => {
    expect(() =>
      Pane.define({
        route: defineRoute({ id: "col-bad", segment: "home/:x" }),
        app: appCol,
        columnOf: index,
        useResolve: false,
        component: () => null,
      }),
    ).toThrow(/columnOf/);
  });
});
