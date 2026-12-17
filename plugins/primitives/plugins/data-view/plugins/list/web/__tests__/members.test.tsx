/**
 * A row's members (`ListViewOptions.members`): rows of ANOTHER collection,
 * read live while the row is open, drawn under it as real entries of the
 * list — the body first, then the members. While open, its members are the
 * list's selectable rows (box, bulk bar, shift-range) and its j / k stops;
 * the row itself is neither.
 *
 * The members' read is a live read (`useMembersRead`); here its reader is
 * replaced by one reporting the rows the test sets per row.
 */

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { useEffect, useState, type ReactNode } from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { LiveListResult } from "@plugins/network/plugins/live/web";
import {
  PluginProvider,
  type LoadedPlugin,
} from "@plugins/framework/plugins/web-sdk/core";
import {
  installStorage,
  QuotaStorage,
} from "@plugins/primitives/plugins/dom/plugins/web-storage/web/testing";
import { sealedRowActivation } from "@plugins/primitives/plugins/data-view/web/testing";
import { KeepScope } from "@plugins/primitives/plugins/kept-state/web";
import { WithShortcuts } from "@plugins/primitives/plugins/shortcuts/web/testing";
import { useMultiSelect } from "@plugins/primitives/plugins/multi-select/web";
import type {
  DataViewFoldMembersSource,
  DataViewMembersRead,
} from "@plugins/primitives/plugins/data-view/core";
import type {
  DataViewRenderProps,
  FieldDef,
} from "@plugins/primitives/plugins/data-view/web";
import {
  listMembers,
  type ListMembers,
  type ListViewOptions,
} from "../../core";

type Parcel = { id: string; name: string };
type Mail = { id: string; subject: string };

// Each row's members as the test sets them; a row absent: its read has not
// answered yet.
const membersOf = new Map<string, Mail[]>();

function readOf(rows: Mail[] | undefined): LiveListResult<unknown> {
  return (rows === undefined
    ? { status: "loading", refetch: async () => {} }
    : {
        status: "ready",
        data: rows,
        canGrow: false,
        growing: false,
        loadMore: () => {},
        refetch: async () => {},
      }) as unknown as LiveListResult<unknown>;
}

vi.mock("../components/entry-members", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../components/entry-members")>();
  return {
    ...actual,
    MembersReader: ({
      readKey,
      onRead,
    }: {
      readKey: string;
      onRead: (read: { key: string; read: LiveListResult<unknown> }) => void;
    }) => {
      const rows = membersOf.get(readKey);
      useEffect(
        () => onRead({ key: readKey, read: readOf(rows) }),
        [onRead, readKey, rows],
      );
      return null;
    },
  };
});

const { ListView } = await import("../components/list-view");

const plugin = {
  id: "data-view-list-members-test",
  description: "list members fixture",
  contributions: [],
} as unknown as LoadedPlugin;

const FIELDS: FieldDef<Parcel>[] = [
  {
    id: "name",
    label: "Name",
    type: "text",
    value: (r) => r.name,
    primary: true,
  },
];

const PARCELS: Parcel[] = [
  { id: "p1", name: "Lamp" },
  { id: "p2", name: "Desk" },
];

/** A bulk action: reads the selection the way a consumer does. */
function DoneAction({ onRun }: { onRun: (ids: string[]) => void }) {
  const { selectedIds } = useMultiSelect();
  return (
    <button type="button" onClick={() => onRun([...selectedIds].sort())}>
      Done
    </button>
  );
}

let place = 0;
function List({
  over = {},
  memberOver = {},
  initialSelected,
  run = () => {},
}: {
  over?: Partial<ListViewOptions<Parcel>>;
  memberOver?: Partial<ListMembers<Parcel, Mail>>;
  initialSelected?: string;
  run?: (ids: string[]) => void;
}): ReactNode {
  const [selected, setSelected] = useState<string | undefined>(initialSelected);
  const options: ListViewOptions<Parcel> = {
    detailOnActivate: true,
    stepKeys: true,
    members: listMembers({
      // Never read: the reader above stands in for the live read.
      read: (p: Parcel) =>
        ({
          collection: {},
          where: { parcel: p.id },
        }) as unknown as DataViewMembersRead<Mail>,
      rowKey: (m) => m.id,
      renderRow: (m) => <span>{m.subject}</span>,
      rowActivation: (m) => () => setSelected(m.id),
      body: (p) => <p>{`tracking of ${p.name}`}</p>,
      ...memberOver,
    }),
    ...over,
  };
  const props: DataViewRenderProps<Parcel> = {
    revealSelection: true,
    placement: {},
    rows: PARCELS,
    fields: FIELDS,
    rowKey: (r) => r.id,
    state: { sort: [], query: "", filter: null },
    setSort: () => {},
    setSortDirection: () => {},
    updateViewOptions: () => {},
    hideField: () => {},
    sortHeader: { active: [], sortable: new Set<string>() },
    setFilter: () => {},
    keep: "members-test",
    setExpanded: () => {},
    now: 0,
    groupOrder: "asc",
    rowsComplete: true,
    sectioning: { kind: "bucket" },
    selectedRowId: selected,
    selection: {
      keep: "members-list",
      bar: "bottom",
      bulkActions: <DoneAction onRun={run} />,
    },
    options,
  };
  return (
    <section data-selected={selected ?? ""}>
      <ListView {...(props as unknown as DataViewRenderProps<unknown>)} />
    </section>
  );
}

function renderList(
  over?: Partial<ListViewOptions<Parcel>>,
  run?: (ids: string[]) => void,
  more: {
    memberOver?: Partial<ListMembers<Parcel, Mail>>;
    initialSelected?: string;
  } = {},
) {
  return render(
    <PluginProvider plugins={[plugin]}>
      <WithShortcuts>
        <KeepScope segment="t:tab">
          <KeepScope segment={`p:${place}`}>
            <List
              {...(over ? { over } : {})}
              {...(run ? { run } : {})}
              {...more}
            />
          </KeepScope>
        </KeepScope>
      </WithShortcuts>
    </PluginProvider>,
  );
}

beforeAll(() => {
  installStorage("local", new QuotaStorage());
  installStorage("session", new QuotaStorage());
});
afterEach(() => {
  cleanup();
  membersOf.clear();
  place += 1;
});

const rowOf = (container: HTMLElement, key: string): HTMLElement =>
  container.querySelector<HTMLElement>(`[data-row-key="${key}"]`)!;
const boxOf = (container: HTMLElement, key: string): HTMLElement | null =>
  container.querySelector<HTMLElement>(
    `[data-row-key="${key}"] [data-selection-box]`,
  );
const checkedKeys = (container: HTMLElement): string[] =>
  [...container.querySelectorAll<HTMLElement>("[data-checked]")].map(
    (el) => el.querySelector<HTMLElement>("[data-row-key]")!.dataset.rowKey!,
  );
/** Every row key drawn, top to bottom. */
const drawn = (container: HTMLElement): string[] =>
  [...container.querySelectorAll<HTMLElement>("[data-row-key]")].map(
    (el) => el.dataset.rowKey!,
  );
const open = (container: HTMLElement, key: string): void => {
  fireEvent.click(
    rowOf(container, key).closest("button") ?? rowOf(container, key),
  );
};

describe("list members", () => {
  it("an open row draws its body, then its members as rows of the list", () => {
    membersOf.set("p1", [
      { id: "t1", subject: "Shipped" },
      { id: "t2", subject: "Out for delivery" },
    ]);
    const { container, getByText } = renderList();
    expect(drawn(container)).toEqual(["p1", "p2"]);
    open(container, "p1");
    expect(rowOf(container, "p1").getAttribute("aria-expanded")).toBe("true");
    expect(drawn(container)).toEqual(["p1", "t1", "t2", "p2"]);
    // The body above the members.
    const body = getByText("tracking of Lamp");
    expect(
      body.compareDocumentPosition(rowOf(container, "t1")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // One row open at a time: opening p2 closes p1.
    membersOf.set("p2", [{ id: "t3", subject: "Delivered" }]);
    open(container, "p2");
    expect(rowOf(container, "p1").getAttribute("aria-expanded")).toBe("false");
    expect(rowOf(container, "p2").getAttribute("aria-expanded")).toBe("true");
    expect(getByText("Delivered")).toBeTruthy();
  });

  it("not known yet is a loading line, never an empty list", () => {
    const { container } = renderList();
    open(container, "p1");
    expect(
      container.querySelector('[data-part="dv.members-loading"]'),
    ).not.toBeNull();
    expect(drawn(container)).toEqual(["p1", "p2"]);
  });

  it("the members are the selectable rows and drive the bulk bar; the row is not", () => {
    membersOf.set("p1", [
      { id: "t1", subject: "Shipped" },
      { id: "t2", subject: "In transit" },
      { id: "t3", subject: "Out for delivery" },
    ]);
    const run = vi.fn();
    const { container, getByText } = renderList(undefined, run);
    // A row with members has no box, open or closed.
    expect(boxOf(container, "p1")).toBeNull();
    open(container, "p1");
    expect(boxOf(container, "p1")).toBeNull();
    // Its members do; a shift-click runs down them.
    fireEvent.click(boxOf(container, "t1")!);
    fireEvent.click(boxOf(container, "t3")!, { shiftKey: true });
    expect(checkedKeys(container)).toEqual(["t1", "t2", "t3"]);
    expect(getByText("3 selected")).toBeTruthy();
    fireEvent.click(getByText("Done"));
    expect(run).toHaveBeenCalledWith(["t1", "t2", "t3"]);
  });

  it("j / k step through the open row's members, never the rows", () => {
    membersOf.set("p1", [
      { id: "t1", subject: "Shipped" },
      { id: "t2", subject: "Out for delivery" },
    ]);
    const { container } = renderList();
    const section = container.querySelector("section")!;
    // Nothing open: nothing to step to.
    act(() => {
      fireEvent.keyDown(document.body, { key: "j" });
    });
    expect(section.dataset.selected).toBe("");
    open(container, "p1");
    act(() => {
      fireEvent.keyDown(document.body, { key: "j" });
    });
    expect(section.dataset.selected).toBe("t1");
    // The selected member is drawn selected.
    const selectedFill = (key: string) =>
      container.querySelector(
        `[data-row-key="${key}"].bg-selected-fill, [data-row-key="${key}"] .bg-selected-fill`,
      ) !== null;
    expect(selectedFill("t1")).toBe(true);
    expect(selectedFill("t2")).toBe(false);
    act(() => {
      fireEvent.keyDown(document.body, { key: "j" });
    });
    expect(section.dataset.selected).toBe("t2");
    // The last member: j goes nowhere (p2 is no row to step to).
    act(() => {
      fireEvent.keyDown(document.body, { key: "j" });
    });
    expect(section.dataset.selected).toBe("t2");
    act(() => {
      fireEvent.keyDown(document.body, { key: "k" });
    });
    expect(section.dataset.selected).toBe("t1");
  });

  it("a member's `cell` draws the members' own fields", () => {
    membersOf.set("p1", [{ id: "t1", subject: "Shipped" }]);
    const TAG: FieldDef<Mail> = {
      id: "tag",
      label: "Tag",
      type: "text",
      value: (m) => m.id,
      cell: (m) => <i data-tag={m.id}>{`tag ${m.id}`}</i>,
    };
    const { container, getByText } = renderList(undefined, undefined, {
      memberOver: {
        fields: [TAG],
        renderRow: (m, { cell }) => (
          <span>
            {m.subject} {cell(TAG)}
          </span>
        ),
      },
    });
    open(container, "p1");
    expect(getByText("tag t1")).toBeTruthy();
    expect(
      rowOf(container, "t1").querySelector('[data-tag="t1"]'),
    ).not.toBeNull();
  });

  it("a selected member of a closed row opens that row, once per selection", () => {
    membersOf.set("p2", [
      { id: "t3", subject: "Delivered" },
      { id: "t4", subject: "Shipped" },
    ]);
    const { container } = renderList(undefined, undefined, {
      initialSelected: "t3",
      memberOver: { selectedOwner: "p2" },
    });
    expect(rowOf(container, "p2").getAttribute("aria-expanded")).toBe("true");
    expect(rowOf(container, "p1").getAttribute("aria-expanded")).toBe("false");
    expect(drawn(container)).toEqual(["p1", "p2", "t3", "t4"]);
    // Closed by the user under the same selection: it stays closed.
    open(container, "p2");
    expect(rowOf(container, "p2").getAttribute("aria-expanded")).toBe("false");
  });

  it("refuses `detail` beside `members`", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => renderList({ detail: () => <p>detail</p> })).toThrow(
      /refuses `detail`/,
    );
  });
});

/** A headed fold (Mail's Inbox bundles): the list's read holds each value's
 *  head; the open row's members are its value's own read. */
type Thread = { id: string; bundle: string | null; head: boolean | null };

const THREAD_FIELDS: FieldDef<Thread>[] = [
  { id: "id", label: "Id", type: "text", value: (r) => r.id, primary: true },
  { id: "bundle", label: "Bundle", type: "text", value: (r) => r.bundle },
  { id: "head", label: "Head", type: "bool", value: (r) => r.head },
];

function FoldList({
  run,
  rows,
}: {
  run: (ids: string[]) => void;
  rows: Thread[];
}): ReactNode {
  const [selected, setSelected] = useState<string | undefined>(undefined);
  const props: DataViewRenderProps<Thread> = {
    revealSelection: true,
    placement: {},
    rows,
    fields: THREAD_FIELDS,
    rowKey: (r) => r.id,
    state: {
      sort: [],
      query: "",
      filter: null,
      fold: { by: "bundle", head: "head" },
    },
    setSort: () => {},
    setSortDirection: () => {},
    updateViewOptions: () => {},
    hideField: () => {},
    sortHeader: { active: [], sortable: new Set<string>() },
    setFilter: () => {},
    keep: "fold-members-test",
    setExpanded: () => {},
    now: 0,
    groupOrder: "asc",
    rowsComplete: true,
    sectioning: { kind: "bucket" },
    selectedRowId: selected,
    rowActivation: sealedRowActivation((t: Thread) => () => setSelected(t.id)),
    selection: {
      keep: "fold-members-list",
      bar: "bottom",
      bulkActions: <DoneAction onRun={run} />,
    },
    options: { stepKeys: true },
    foldBy: {
      headSummary: () => ({ count: 3, more: false }),
    },
    // Never read: the reader above stands in for the live read.
    foldMembers: {
      collection: {},
      query: () => ({ where: {} }),
    } as unknown as DataViewFoldMembersSource,
    readOrder: (x: Thread, y: Thread) =>
      x.id < y.id ? -1 : x.id > y.id ? 1 : 0,
  };
  return (
    <section data-selected={selected ?? ""}>
      <ListView {...(props as unknown as DataViewRenderProps<unknown>)} />
    </section>
  );
}

describe("an open headed fold's members", () => {
  const a: Thread = { id: "a", bundle: "code", head: true };
  const b: Thread = { id: "b", bundle: null, head: null };
  const c: Thread = { id: "c", bundle: "code", head: false };
  const e: Thread = { id: "e", bundle: "code", head: false };

  it("are selectable, shift-ranged and stepped through, as a row's members are", () => {
    membersOf.set("code", [
      a as unknown as Mail,
      c as unknown as Mail,
      e as unknown as Mail,
    ]);
    const run = vi.fn();
    const { container, getByText } = render(
      <PluginProvider plugins={[plugin]}>
        <WithShortcuts>
          <KeepScope segment="t:tab">
            <KeepScope segment={`p:${place}`}>
              <FoldList run={run} rows={[a, b]} />
            </KeepScope>
          </KeepScope>
        </WithShortcuts>
      </PluginProvider>,
    );
    fireEvent.click(container.querySelector('[data-fold-row="code"]')!);
    expect(drawn(container)).toEqual(["a", "c", "e", "b"]);
    // j / k step through the read's members, then on to b.
    const section = container.querySelector("section")!;
    act(() => {
      fireEvent.keyDown(document.body, { key: "j" });
    });
    expect(section.dataset.selected).toBe("a");
    act(() => {
      fireEvent.keyDown(document.body, { key: "j" });
    });
    expect(section.dataset.selected).toBe("c");
    act(() => {
      fireEvent.keyDown(document.body, { key: "j" });
    });
    expect(section.dataset.selected).toBe("e");
    act(() => {
      fireEvent.keyDown(document.body, { key: "j" });
    });
    expect(section.dataset.selected).toBe("b");
    // c and e come from the value's own read, not the list's: selectable.
    fireEvent.click(boxOf(container, "a")!);
    fireEvent.click(boxOf(container, "e")!, { shiftKey: true });
    expect(checkedKeys(container)).toEqual(["a", "c", "e"]);
    expect(getByText("3 selected")).toBeTruthy();
    fireEvent.click(getByText("Done"));
    expect(run).toHaveBeenCalledWith(["a", "c", "e"]);
  });
});
