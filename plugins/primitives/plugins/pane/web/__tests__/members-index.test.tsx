import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";

import type { LoadedPlugin } from "@plugins/framework/plugins/web-sdk/core";
import {
  type AnyPane,
  Pane,
  type PaneStore,
  usePaneMatch,
} from "@plugins/primitives/plugins/pane/web";
import { defineApp, defineRoute } from "@plugins/primitives/plugins/pane/core";
import { computeOpen } from "../pane";
import { createTestSurfaceStore, TestSurface } from "../testing";
import { symbol } from "@plugins/ui/plugins/icons/core";

// An app FAMILY's members are apps that are data (`/fam/<key>`, known at run
// time), so no pane can name one. `Pane.defineMembersIndex` is the index of
// every app one segment under its host: each member's bare root resolves to
// it, handed the member's key — and the host's surface waiting on a member's
// path (a member not read yet, or gone) draws the same pane.

const host = defineApp({
  id: "mi-host",
  name: "Family host",
  basePath: "/fam",
  icon: symbol("science"),
  listed: false,
});

const hostIndex = Pane.define({
  route: defineRoute({ id: "mi-host-index", segment: "" }),
  app: host,
  appIndex: true,
  component: () => null,
});
const memberIndex = Pane.defineMembersIndex({
  route: defineRoute({ id: "mi-member-index", segment: "" }),
  app: host,
  members: "member",
  component: () => null,
});

function plugin(panes: AnyPane[]) {
  return {
    id: "mi-plugin",
    description: "members-index test fixture",
    contributions: panes.map((pane) => Pane.Register({ pane })),
  } as unknown as LoadedPlugin;
}

/** Prints the matched panes, each `id(param=value,…)`. */
function MatchProbe() {
  const panes = usePaneMatch()?.panes ?? [];
  const text = panes
    .map(
      (e) =>
        `${e.pane.id}(${Object.entries(e.params)
          .map(([k, v]) => `${k}=${v}`)
          .join(",")})`,
    )
    .join(" ");
  return <div data-testid="match">{text || "none"}</div>;
}

function shown(basePath: string): string {
  const view = render(
    <TestSurface
      store={store}
      basePath={basePath}
      plugins={[plugin([hostIndex, memberIndex])]}
    >
      <MatchProbe />
    </TestSurface>,
  );
  const text = view.getByTestId("match").textContent ?? "";
  view.unmount();
  return text;
}

let store: PaneStore;

beforeEach(() => {
  store = createTestSurfaceStore({ live: false });
});

afterEach(cleanup);

describe("Pane.defineMembersIndex", () => {
  it("is each member's index, handed the member's key", () => {
    expect(shown("/fam/game")).toBe("mi-member-index(member=game)");
  });

  it("leaves the host's own bare root to the host's index", () => {
    expect(shown("/fam")).toBe("mi-host-index()");
  });

  it("is no index two segments under the host, nor of another app", () => {
    expect(shown("/fam/game/x")).toBe("none");
    expect(shown("/other/game")).toBe("none");
  });

  it("answers a member's path waiting on the host's surface", () => {
    store.seedPending("game");
    expect(shown("/fam")).toBe("mi-member-index(member=game)");
  });

  it("answers a pending member path that carries views", () => {
    store.seedPending("game;view.list=all");
    expect(shown("/fam")).toBe("mi-member-index(member=game)");
  });

  it("links to the member's base path", () => {
    expect(memberIndex.link(host, { member: "game" })).toBe("/fam/game");
    expect(() =>
      memberIndex.link(host, { member: "a/b" } as { member: string }),
    ).toThrow(/one URL segment/);
  });

  it("refuses a host at the root", () => {
    const rootHost = defineApp({
      id: "mi-root-host",
      name: "Root host",
      basePath: "/",
      icon: symbol("science"),
      listed: false,
    });
    const rootMembers = Pane.defineMembersIndex({
      route: defineRoute({ id: "mi-root-members", segment: "" }),
      app: rootHost,
      members: "member",
      component: () => null,
    });
    expect(() =>
      render(
        <TestSurface
          store={store}
          basePath="/x"
          plugins={[plugin([rootMembers])]}
        >
          <MatchProbe />
        </TestSurface>,
      ),
    ).toThrow(/base path of its own/);
  });

  it("lands an open on the member's own base path", () => {
    const next = computeOpen(
      [],
      undefined,
      memberIndex._internal,
      { member: "game" },
      { mode: "root" },
    );
    expect(next.landing?.member).toBe("game");
    expect(() =>
      computeOpen([], undefined, memberIndex._internal, {}, { mode: "root" }),
    ).toThrow(/addressed by the member/);
  });

  it("refuses a route with a URL part", () => {
    expect(() =>
      Pane.defineMembersIndex({
        // @ts-expect-error a members index's route has no segment
        route: defineRoute({ id: "mi-bad", segment: "x" }),
        app: host,
        members: "member",
        component: () => null,
      }),
    ).toThrow(/no segment/);
  });
});
