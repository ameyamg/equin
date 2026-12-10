/**
 * A list row's own live reads follow the rows on screen
 * (task-1795743274-oyeezx): a `renderRow` reading a row of another collection
 * by id (`useLive(c, { id })`), drawn for 60 rows of which a screenful is on
 * screen, holds ONE `{ ids }` subscription of that collection over the rows
 * on screen — not one per mounted row — and it moves with the screen.
 * Through the real body on a laid-out page (`mountPagedDataView`).
 *
 * Run: `./equin test plugins/primitives/plugins/data-view/plugins/list`.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "@plugins/primitives/plugins/log-channels/web",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    clientLog: () => {},
  }),
);

import { cleanup, waitFor } from "@testing-library/react";
import { liveCollection } from "@plugins/network/plugins/live/core";
import { useLive } from "@plugins/network/plugins/live/web";
import { textField } from "@plugins/fields/plugins/text/plugins/config/core";
import type { FieldDef } from "@plugins/primitives/plugins/data-view/core";
import {
  mountPagedDataView,
  PAGED_VIEWPORT_PX,
  type PagedDataView,
} from "@plugins/primitives/plugins/data-view/web/testing";
import { rowRead } from "@plugins/primitives/plugins/data-view/web";
import type { ListRowState } from "../../core";
import { ListView } from "../components/list-view";

afterEach(cleanup);

interface Item {
  id: string;
  name: string;
}

const FIELDS: FieldDef<Item>[] = [
  {
    id: "name",
    label: "Name",
    type: "plain",
    value: (r) => r.name,
    primary: true,
  },
];

const ITEMS: Item[] = Array.from({ length: 60 }, (_, i) => ({
  id: `i${i}`,
  name: `item ${i}`,
}));

const owners = liveCollection("test.row-live-reads.owners", {
  fields: { id: textField({ label: "Id" }) },
  id: "id",
  sortable: ["id"],
  default: { orderBy: [["id", "asc"]], limit: 50 },
  maxLimit: 100,
});

/** What the row draws: its owner, read by id — a chip's read. */
function OwnerChip({ id }: { id: string }) {
  useLive(owners, { id: `o-${id}` });
  return null;
}

/** The `:rows` tuples of `owners` the client holds observed now. */
function ownerReads(dv: PagedDataView) {
  const held = new Map<string, number>();
  const observe = dv.notifications.observe.bind(dv.notifications);
  const unobserve = dv.notifications.unobserve.bind(dv.notifications);
  vi.spyOn(dv.notifications, "observe").mockImplementation(
    (key, params, ...rest) => {
      if (key === `${owners.key}:rows`) {
        const ids = (params as { ids: string }).ids;
        held.set(ids, (held.get(ids) ?? 0) + 1);
      }
      observe(key, params, ...rest);
    },
  );
  vi.spyOn(dv.notifications, "unobserve").mockImplementation(
    (key, params, ...rest) => {
      if (key === `${owners.key}:rows`) {
        const ids = (params as { ids: string }).ids;
        const n = (held.get(ids) ?? 0) - 1;
        if (n > 0) held.set(ids, n);
        else held.delete(ids);
      }
      unobserve(key, params, ...rest);
    },
  );
  return () => [...held.keys()];
}

describe("list rows' own live reads", () => {
  it("are one { ids } read over the rows on screen, following the scroll", async () => {
    const dv = mountPagedDataView<Item>({
      view: { type: "list", component: ListView },
      bundle: () => ({
        fields: FIELDS,
        rows: ITEMS,
        rowKey: (r) => r.id,
        viewOptions: {
          list: { renderRow: (r: Item) => <OwnerChip id={r.id} /> },
        },
      }),
      layout: "stack",
    });
    const reads = ownerReads(dv);
    await waitFor(() => expect(dv.drawnRows()).toHaveLength(ITEMS.length));
    // Every row is mounted; only a screenful is read, in ONE subscription.
    await waitFor(() => expect(reads()).toHaveLength(1));
    const onScreen = reads()[0]!.split(",");
    expect(onScreen.length).toBeGreaterThan(0);
    expect(onScreen.length).toBeLessThan(ITEMS.length / 2);
    expect(onScreen).toContain("o-i0");

    // Scrolled to the end: the read moves with the rows on screen.
    dv.scrollTo(dv.contentHeight() - PAGED_VIEWPORT_PX);
    await dv.settle();
    await waitFor(() => {
      const now = reads();
      expect(now).toHaveLength(1);
      expect(now[0]!.split(",")).toContain("o-i59");
      expect(now[0]!.split(",")).not.toContain("o-i0");
    });
  });

  it("a renderRow draws a row-read field through its `cell`: one { ids } read over the rows on screen", async () => {
    // The field as its author declares it — no cell of its own; held by the
    // DataView, placed by the row renderer.
    const owner: FieldDef<Item> = {
      id: "owner",
      label: "Owner",
      value: () => "",
      rowRead: rowRead({
        collection: owners,
        id: (r: Item) => `o-${r.id}`,
        cell: (r: Item) => <span data-owner={r.id} />,
      }),
    };
    const dv = mountPagedDataView<Item>({
      view: { type: "list", component: ListView },
      bundle: () => ({
        fields: [...FIELDS, owner],
        rows: ITEMS,
        rowKey: (r) => r.id,
        viewOptions: {
          list: {
            renderRow: (_r: Item, { cell }: ListRowState<Item>) => cell(owner),
          },
        },
      }),
      layout: "stack",
    });
    const reads = ownerReads(dv);
    await waitFor(() => expect(dv.drawnRows()).toHaveLength(ITEMS.length));
    await waitFor(() => expect(reads()).toHaveLength(1));
    expect(reads()[0]!.split(",")).toContain("o-i0");
    expect(reads()[0]!.split(",").length).toBeLessThan(ITEMS.length / 2);
  });
});
