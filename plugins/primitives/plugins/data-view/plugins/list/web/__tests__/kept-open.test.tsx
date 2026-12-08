import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import {
  PluginProvider,
  type LoadedPlugin,
} from "@plugins/framework/plugins/web-sdk/core";
import { WithShortcuts } from "@plugins/primitives/plugins/shortcuts/web/testing";
import {
  installStorage,
  QuotaStorage,
} from "@plugins/primitives/plugins/dom/plugins/web-storage/web/testing";
import {
  flushKept,
  KeepScope,
} from "@plugins/primitives/plugins/kept-state/web";
import type {
  DataViewRenderProps,
  FieldDef,
} from "@plugins/primitives/plugins/data-view/web";
import { ListView } from "../components/list-view";

/**
 * The one open `detailExclusive` detail is view state of the list's place:
 * a remount of the same place (≡ a reload) gives it back, another place
 * starts with every detail closed. It used to be React state, lost on every
 * reload (the decisions tray's open decision closed on F5).
 */

beforeAll(() => {
  installStorage("local", new QuotaStorage());
  installStorage("session", new QuotaStorage());
});
afterEach(cleanup);

const plugin = {
  id: "data-view-list-kept-open-test",
  description: "list kept-open fixture",
  contributions: [],
} as unknown as LoadedPlugin;

type Row = { id: string; name: string };

const FIELDS: FieldDef<Row>[] = [
  {
    id: "name",
    label: "Name",
    type: "text",
    value: (r) => r.name,
    primary: true,
  },
];

const ROWS: Row[] = [1, 2, 3].map((i) => ({ id: `r${i}`, name: `row ${i}` }));

function List() {
  const props: DataViewRenderProps<Row> = {
    revealSelection: true,
    placement: {},
    rows: ROWS,
    fields: FIELDS,
    rowKey: (r) => r.id,
    state: { sort: [], query: "", filter: null },
    setSort: () => {},
    setSortDirection: () => {},
    updateViewOptions: () => {},
    hideField: () => {},
    sortHeader: { active: [], sortable: new Set<string>() },
    setFilter: () => {},
    expanded: {},
    keep: "surface/list",
    setExpanded: () => {},
    now: 0,
    groupOrder: "asc",
    rowsComplete: true,
    sectioning: { kind: "bucket" },
    options: {
      detailOnActivate: true,
      detailExclusive: true,
      detail: (r: Row) => <p>{`detail of ${r.id}`}</p>,
    },
  };
  return <ListView {...(props as unknown as DataViewRenderProps<unknown>)} />;
}

function mountIn(place: string) {
  return render(
    <PluginProvider plugins={[plugin]}>
      <WithShortcuts>
        <KeepScope segment="t:tab">
          <KeepScope segment={place}>
            <List />
          </KeepScope>
        </KeepScope>
      </WithShortcuts>
    </PluginProvider>,
  );
}

/** The details shown open (one folding away is still painted, closed). */
function openDetails(): string[] {
  return screen
    .queryAllByText(/^detail of /)
    .filter((p) => p.closest('[data-state="closed"]') === null)
    .map((p) => p.textContent ?? "");
}

describe("list exclusive detail", () => {
  it("is given back on a remount of the same place, not in another", () => {
    const first = mountIn("p:kept");
    expect(openDetails()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: /row 2/ }));
    expect(openDetails()).toEqual(["detail of r2"]);
    first.unmount();
    flushKept();

    const again = mountIn("p:kept");
    expect(openDetails()).toEqual(["detail of r2"]);
    again.unmount();

    mountIn("p:fresh");
    expect(openDetails()).toEqual([]);
  });
});
