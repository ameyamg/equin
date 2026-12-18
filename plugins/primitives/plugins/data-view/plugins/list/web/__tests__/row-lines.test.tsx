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
import { ListView, subtitleLines } from "../components/list-view";

// No contributions are needed: every field here is plain text with no `onEdit`,
// so `FieldCell` renders `String(value)` and never reaches a contributed cell or
// editor. The provider exists only because the view's resolve hooks read slots.
const plugin = {
  id: "data-view-list-row-lines-test",
  description: "list row-shape fixture",
  contributions: [],
} as unknown as LoadedPlugin;

type Row = { id: string; name: string; status: string; when: string };

const FIELDS: FieldDef<Row>[] = [
  {
    id: "name",
    label: "Name",
    type: "text",
    value: (r) => r.name,
    primary: true,
  },
  { id: "status", label: "Status", type: "text", value: (r) => r.status },
  {
    id: "when",
    label: "When",
    type: "text",
    value: (r) => r.when,
    align: "end",
  },
];

const ROW: Row = { id: "1", name: "alpha", status: "todo", when: "5m" };

function renderList(
  options?: unknown,
  row: Row = ROW,
  place: Record<string, "title" | "line2" | "trail" | "edge"> = {
    status: "line2",
    when: "edge",
  },
  fields: FieldDef<Row>[] = FIELDS,
) {
  const props: DataViewRenderProps<Row> = {
    revealSelection: true,
    placement: { place },
    rows: [row],
    fields,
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
    // Grouping inputs. These fixtures render UNGROUPED, so the clock is never
    // consulted — a pinned zero states that rather than borrowing the real one.
    now: 0,
    groupOrder: "asc",
    rowsComplete: true,
    sectioning: { kind: "bucket" },
    options,
  };
  return render(
    <PluginProvider plugins={[plugin]}>
      <ListView {...(props as DataViewRenderProps<unknown>)} />
    </PluginProvider>,
  );
}

afterEach(cleanup);

describe("data-view list row shape", () => {
  it("puts title, subtitle and trailing on ONE line by default", () => {
    const { getByText } = renderList({ lines: 1 });

    // `getByText` matches on an element's DIRECT text children, so this is the
    // title's own `<Text>` leaf, not an ancestor that merely contains it.
    const title = getByText("alpha");
    const trailing = getByText("5m");
    const line = title.parentElement;

    // The structural claim of `lines: 1`: the trailing cell is a sibling leaf in
    // the SAME line box as the title, not a sibling of a stacked column.
    expect(line?.contains(trailing)).toBe(true);
    // The `·` join extends to the seam with the title — on one line the title is
    // simply the run's first term.
    expect(line?.textContent).toContain("alpha · todo");
  });

  it("keeps a stacked row's trailing fields on one line under stackedTrailing slots", () => {
    const fields: FieldDef<Row>[] = [
      ...FIELDS,
      { id: "tag", label: "Tag", type: "text", value: () => "rock" },
    ];
    const place = { status: "line2", tag: "trail", when: "edge" } as const;
    const column = renderList(undefined, ROW, place, fields);
    const columnCell = column
      .getByText("rock")
      .closest("[data-list-slot]")!.parentElement!;
    // The default: one column of lines, a field per line, no aligned slots.
    expect(columnCell.className).not.toContain("gap-list-slot");
    cleanup();

    const slots = renderList({ stackedTrailing: "slots" }, ROW, place, fields);
    const tag = slots.getByText("rock").closest("[data-list-slot]")!;
    const when = slots.getByText("5m").closest("[data-list-slot]")!;
    // "slots": both fields are aligned slots of ONE trailing cell (side by
    // side, spaced by `listSlotGap`), outside the stacked title column.
    expect(tag.parentElement).toBe(when.parentElement);
    expect(tag.parentElement!.className).toContain("gap-list-slot");
    expect(tag.getAttribute("style")).toContain("--list-slot-w-0");
    const title = slots.getByText("alpha");
    expect(title.parentElement?.parentElement?.contains(tag)).toBe(false);
  });

  it("stacks the subtitle under the title when line 2 holds a field", () => {
    const { getByText } = renderList();

    const title = getByText("alpha");
    const subtitle = getByText("todo");
    const trailing = getByText("5m");

    // The stacked column holds both the title and the subtitle…
    // The title sits in its own line (with its marks), inside the column.
    const column = title.parentElement?.parentElement;
    expect(column?.contains(subtitle)).toBe(true);
    // …and the trailing cell sits OUTSIDE it, pushed right of the whole two-line
    // block, exactly as this shape has always rendered.
    expect(column?.contains(trailing)).toBe(false);
    // No leading separator: the subtitle starts its own line, so it starts its
    // own run.
    expect(subtitle.textContent).toBe("todo");
  });

  it("leaves an empty subtitle value out of the run, in both shapes", () => {
    for (const options of [{ lines: 1 }, undefined]) {
      const { container, queryByText } = renderList(options, {
        ...ROW,
        status: "",
      });
      // No italic placeholder and no dangling separator after the title.
      expect(queryByText("Empty")).toBeNull();
      expect(container.textContent).toBe("alpha5m");
      cleanup();
    }
  });

  it("stacks a two-line row's trailing fields in one right-aligned column", () => {
    const { getByText } = renderList(
      undefined,
      ROW,
      { status: "line2", when: "trail", name: "title" },
      [
        ...FIELDS,
        { id: "kind", label: "Kind", type: "text", value: () => "x" },
      ],
    );
    const when = getByText("5m");
    const kind = getByText("x");
    // Both trailing fields are lines of ONE column (a field per line), not
    // side-by-side slots.
    const column = when.closest("[data-list-slot]")?.parentElement;
    expect(column?.contains(kind)).toBe(true);
    expect(column?.className).toContain("items-end");
    expect(column?.className).toContain("flex-col");
  });
});

describe("subtitleLines", () => {
  it("joins adjacent text terms and gives each chip term a line", () => {
    // text, text, chip, text, chip, chip
    const isChip = [false, false, true, false, true, true];
    expect(subtitleLines([0, 1, 2, 3, 4, 5], isChip)).toEqual([
      [0, 1],
      [2],
      [3],
      [4],
      [5],
    ]);
  });

  it("follows the drawn terms only (an empty term is skipped)", () => {
    expect(subtitleLines([0, 2], [false, false, false])).toEqual([[0, 2]]);
    expect(subtitleLines([], [])).toEqual([]);
  });
});
