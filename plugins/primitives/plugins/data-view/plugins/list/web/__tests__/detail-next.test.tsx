import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import {
  PluginProvider,
  type LoadedPlugin,
} from "@plugins/framework/plugins/web-sdk/core";
import { WithShortcuts } from "@plugins/primitives/plugins/shortcuts/web/testing";
import type {
  DataViewRenderProps,
  FieldDef,
} from "@plugins/primitives/plugins/data-view/web";
import type { ListDetailControls } from "../../core";
import { ListView } from "../components/list-view";

/**
 * A row's detail moves on (`ListDetailControls.openNext`): this detail
 * closes, the next drawn row's opens — and on the last row nothing changes.
 */

const plugin = {
  id: "data-view-list-detail-next-test",
  description: "list detail-next fixture",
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

const ROWS: Row[] = [1, 2, 3, 4].map((i) => ({
  id: `r${i}`,
  name: `row ${i}`,
}));

/** r2 is skipped, r4 is a lower tier than r1 and r3 (r1 and r3 tier 0). */
const RANK = (r: Row): number | null =>
  r.id === "r2" ? null : r.id === "r4" ? 1 : 0;

/** A list whose expand map is held here, each detail a Next button. */
function DetailList({
  exclusive,
  ranked = false,
  openRowId,
}: {
  exclusive: boolean;
  ranked?: boolean;
  openRowId?: string;
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [last, setLast] = useState<string>("");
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
    expanded,
    keep: "test",
    setExpanded: (changes) =>
      setExpanded((prev) => {
        const next = { ...prev };
        for (const c of changes) next[c.id] = c.expanded;
        return next;
      }),
    now: 0,
    groupOrder: "asc",
    rowsComplete: true,
    sectioning: { kind: "bucket" },
    options: {
      detailOnActivate: true,
      detailExclusive: exclusive,
      ...(openRowId === undefined ? {} : { openRowId }),
      detail: (r: Row, controls: ListDetailControls<Row>) => (
        <button
          type="button"
          onClick={() =>
            setLast(controls.openNext(ranked ? RANK : undefined) ?? "none")
          }
        >
          {`next from ${r.id}`}
        </button>
      ),
    },
  };
  return (
    <section data-testid="list" data-last={last}>
      <ListView {...(props as unknown as DataViewRenderProps<unknown>)} />
    </section>
  );
}

/** The details shown open (one folding away is still painted, closed). */
function openDetails(): string[] {
  return screen
    .queryAllByRole("button", { name: /^next from / })
    .filter((b) => b.closest('[data-state="closed"]') === null)
    .map((b) => b.textContent ?? "");
}

afterEach(cleanup);

describe("list detail openNext", () => {
  it("closes this detail and opens the next row's, then stops at the end", () => {
    render(
      <PluginProvider plugins={[plugin]}>
        <WithShortcuts>
          <DetailList exclusive />
        </WithShortcuts>
      </PluginProvider>,
    );
    // Exclusive: the open detail is the list's own, none at first.
    expect(openDetails()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: /row 1/ }));
    expect(openDetails()).toEqual(["next from r1"]);
    fireEvent.click(screen.getByRole("button", { name: "next from r1" }));
    expect(openDetails()).toEqual(["next from r2"]);
    expect(screen.getByTestId("list").getAttribute("data-last")).toBe("r2");
    fireEvent.click(screen.getByRole("button", { name: "next from r2" }));
    fireEvent.click(screen.getByRole("button", { name: "next from r3" }));
    fireEvent.click(screen.getByRole("button", { name: "next from r4" }));
    // The last row: nothing to open, its detail stays.
    expect(openDetails()).toEqual(["next from r4"]);
    expect(screen.getByTestId("list").getAttribute("data-last")).toBe("none");
  });

  it("with a rank, skips rows and prefers the lowest tier, wrapping round", () => {
    render(
      <PluginProvider plugins={[plugin]}>
        <WithShortcuts>
          <DetailList exclusive ranked />
        </WithShortcuts>
      </PluginProvider>,
    );
    const last = () => screen.getByTestId("list").getAttribute("data-last");
    fireEvent.click(screen.getByRole("button", { name: /row 1/ }));
    // r2 skipped; r3 (tier 0) before r4 (tier 1).
    fireEvent.click(screen.getByRole("button", { name: "next from r1" }));
    expect(openDetails()).toEqual(["next from r3"]);
    // From r3: r4 is tier 1, r1 (wrapping round) is tier 0 — r1 wins.
    fireEvent.click(screen.getByRole("button", { name: "next from r3" }));
    expect(openDetails()).toEqual(["next from r1"]);
    expect(last()).toBe("r1");
  });

  it("openRowId opens that row's detail, again only when the id changes", () => {
    const tree = (openRowId: string) => (
      <PluginProvider plugins={[plugin]}>
        <WithShortcuts>
          <DetailList exclusive openRowId={openRowId} />
        </WithShortcuts>
      </PluginProvider>
    );
    const { rerender } = render(tree("r3"));
    expect(openDetails()).toEqual(["next from r3"]);
    // The user closes it: the same id asks nothing again.
    fireEvent.click(screen.getByRole("button", { name: /row 3/ }));
    rerender(tree("r3"));
    expect(openDetails()).toEqual([]);
    // Another id opens that row, in place of any open one.
    fireEvent.click(screen.getByRole("button", { name: /row 1/ }));
    rerender(tree("r2"));
    expect(openDetails()).toEqual(["next from r2"]);
  });
});
