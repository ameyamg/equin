import { useMemo, useState, type ReactNode } from "react";
import { Rank } from "@plugins/primitives/plugins/rank/core";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import {
  DataView,
  type FieldDef,
  type ManualOrderConfig,
  type RowDropConfig,
} from "../../web";
import { defineDataView, type DataViewLockedView } from "../../core";

/**
 * Every drop ring a list draws, on lists that take the drops (no app list
 * does all of them):
 *
 * - **Native drops** (`rowDrop`, placement `"into"`): a folder row takes a
 *   drag carrying `DROP_MIME` (`DropRow`'s ring), and each section's empty
 *   space takes it too (`DropBackground`'s ring). No real drag carries the
 *   type: dispatch `dragenter` / `dragover` with a `DataTransfer` holding it
 *   (the page's console) on a row.
 * - **Rows moved across sections** (`manualOrder.onReseat`): drag a row by
 *   its handle onto another section's header (`HeaderDropTarget`) or onto
 *   the empty band of "Done", the section no row holds yet
 *   (`EmptySectionBand`).
 *
 * Nothing is written: a drop changes this exhibit's own state only.
 */

/** The type the native-drop list takes. */
const DROP_MIME = "application/x-equin-exhibit-drop";

interface Item {
  id: string;
  name: string;
  kind: "folder" | "file";
  lane: "todo" | "doing" | "done";
  rank: string;
}

const ITEMS: Item[] = [
  { id: "i1", name: "Designs", kind: "folder", lane: "todo", rank: "a0" },
  { id: "i2", name: "notes.md", kind: "file", lane: "todo", rank: "a1" },
  { id: "i3", name: "Invoices", kind: "folder", lane: "todo", rank: "a2" },
  { id: "i4", name: "Photos", kind: "folder", lane: "doing", rank: "a3" },
  { id: "i5", name: "todo.txt", kind: "file", lane: "doing", rank: "a4" },
];

const FIELDS: FieldDef<Item>[] = [
  {
    id: "name",
    label: "Name",
    type: "text",
    value: (r) => r.name,
    primary: true,
  },
  {
    id: "kind",
    label: "Kind",
    type: "enum",
    value: (r) => r.kind,
    options: [
      { value: "folder", label: "Folder" },
      { value: "file", label: "File" },
    ],
  },
  {
    id: "lane",
    label: "Lane",
    type: "enum",
    value: (r) => r.lane,
    options: [
      { value: "todo", label: "To do" },
      { value: "doing", label: "Doing" },
      // No row holds it: an empty section, its band a drop target.
      { value: "done", label: "Done", alwaysGroup: true },
    ],
  },
];

const BY_LANE: readonly DataViewLockedView[] = [
  {
    id: "lanes",
    name: "Lanes",
    view: {
      type: "list",
      groupBy: { fieldId: "lane", groupingId: "value" },
      sort: [],
      properties: [
        { id: "name" },
        { id: "kind" },
        { id: "lane", hidden: true },
      ],
    },
  },
];

const NATIVE = defineDataView("primitives.data-view.exhibit.drop-rings.native");
const RESEAT = defineDataView("primitives.data-view.exhibit.drop-rings.reseat");

const ROW_DROP: RowDropConfig<Item> = {
  accepts: (r, types) => r.kind === "folder" && types.includes(DROP_MIME),
  onDrop: () => undefined,
  background: {
    accepts: (types) => types.includes(DROP_MIME),
    onDrop: () => undefined,
  },
};

function NativeDrops(): ReactNode {
  return (
    <DataView<Item>
      rows={ITEMS}
      fields={FIELDS}
      rowKey={(r) => r.id}
      storageKey={NATIVE}
      views={["list"]}
      defaultView="list"
      viewEdits={{ mode: "draft", home: "lanes", locked: BY_LANE }}
      rowDrop={ROW_DROP}
      emptyState="Nothing."
    />
  );
}

function Reseats(): ReactNode {
  const [items, setItems] = useState(ITEMS);
  const manualOrder = useMemo<ManualOrderConfig<Item>>(
    () => ({
      getRank: (r) => Rank.from(r.rank),
      onMove: (id, dest) =>
        setItems((all) =>
          all.map((r) => (r.id === id ? { ...r, rank: String(dest.rank) } : r)),
        ),
      onReseat: (id, dest) =>
        setItems((all) =>
          all.map((r) =>
            r.id === id ? { ...r, lane: dest.groupKey as Item["lane"] } : r,
          ),
        ),
    }),
    [],
  );
  return (
    <DataView<Item>
      rows={items}
      fields={FIELDS}
      rowKey={(r) => r.id}
      storageKey={RESEAT}
      views={["list"]}
      defaultView="list"
      viewEdits={{ mode: "draft", home: "lanes", locked: BY_LANE }}
      manualOrder={manualOrder}
      emptyState="Nothing."
    />
  );
}

export default function DropRingsExhibit(): ReactNode {
  return (
    <Stack gap="xl">
      <section data-exhibit-part="native">
        <Text variant="label">
          Native drops: folder rows and the empty space
        </Text>
        <NativeDrops />
      </section>
      <section data-exhibit-part="reseat">
        <Text variant="label">Rows moved across sections</Text>
        <Reseats />
      </section>
    </Stack>
  );
}
