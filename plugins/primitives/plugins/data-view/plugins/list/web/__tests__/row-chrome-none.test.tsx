import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render } from "@testing-library/react";
import {
  PluginProvider,
  type LoadedPlugin,
} from "@plugins/framework/plugins/web-sdk/core";
import type {
  DataViewRenderProps,
  FieldDef,
} from "@plugins/primitives/plugins/data-view/web";
import { ListView } from "../components/list-view";

/**
 * `rowChrome: "none"`: a row that is its own surface (a card) is drawn as its
 * `renderRow` body alone — no `Row` box around it — still marked with its key
 * for the DataView's on-screen measurement; what only the chrome draws is
 * refused.
 */

const plugin = {
  id: "data-view-list-row-chrome-none-test",
  description: "list rowChrome none fixture",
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

function renderList(over: Partial<DataViewRenderProps<Row>>) {
  const props: DataViewRenderProps<Row> = {
    revealSelection: true,
    placement: {},
    rows: [
      { id: "a", name: "first" },
      { id: "b", name: "second" },
    ],
    fields: FIELDS,
    rowKey: (r) => r.id,
    state: { sort: [], query: "", filter: null },
    setSort: () => {},
    setSortDirection: () => {},
    updateViewOptions: () => {},
    hideField: () => {},
    sortHeader: { active: [], sortable: new Set<string>() },
    setFilter: () => {},
    keep: "test",
    setExpanded: () => {},
    now: 0,
    groupOrder: "asc",
    rowsComplete: true,
    sectioning: { kind: "bucket" },
    options: undefined,
    ...over,
  };
  return render(
    <PluginProvider plugins={[plugin]}>
      <ListView {...(props as unknown as DataViewRenderProps<unknown>)} />
    </PluginProvider>,
  );
}

afterEach(cleanup);

describe("list rowChrome: none", () => {
  it("draws each row as its body alone, keyed for the measurement", () => {
    const { getByText } = renderList({
      options: {
        rowChrome: "none",
        renderRow: (r: Row) => <article className="card">{r.name}</article>,
      },
    });
    const card = getByText("first");
    const box = card.parentElement!;
    expect(box.getAttribute("data-row-key")).toBe("a");
    // Nothing between the keyed box and the body: no Row chrome.
    expect(box.children).toHaveLength(1);
    expect(box.firstElementChild).toBe(card);
    expect(
      getByText("second").parentElement!.getAttribute("data-row-key"),
    ).toBe("b");
  });

  it("refuses a list with no renderRow", () => {
    expect(() => renderList({ options: { rowChrome: "none" } })).toThrow(
      /no `renderRow`/,
    );
  });

  it("refuses a frame", () => {
    expect(() =>
      renderList({
        options: {
          rowChrome: "none",
          frame: "card",
          renderRow: (r: Row) => <span>{r.name}</span>,
        },
      }),
    ).toThrow(/`frame`/);
  });
});
