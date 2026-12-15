import { useState, type ReactNode } from "react";
import { symbol } from "@plugins/ui/plugins/icons/core";
import {
  DataView,
  type FieldDef,
} from "@plugins/primitives/plugins/data-view/web";
import {
  defineDataView,
  type DataViewLockedView,
} from "@plugins/primitives/plugins/data-view/core";

/** One card: a title (its monogram is the cover) and the shelf it is on. */
interface Card {
  id: string;
  title: string;
  shelf: string;
}

const WORDS = [
  "Amber",
  "Birch",
  "Cobalt",
  "Dune",
  "Ember",
  "Fjord",
  "Grove",
  "Harbor",
  "Iris",
  "Juniper",
  "Kestrel",
  "Lagoon",
];
const SHELVES = ["North", "East", "South", "West"];

/** `n` cards, the same set on every load. */
function cards(n: number): Card[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `card-${i}`,
    title: `${WORDS[i % WORDS.length]} ${i + 1}`,
    shelf: SHELVES[Math.floor(i / 7) % SHELVES.length]!,
  }));
}

const ROWS = cards(240);

const FIELDS: FieldDef<Card>[] = [
  {
    id: "title",
    label: "Title",
    type: "text",
    value: (c) => c.title,
    primary: true,
  },
  {
    id: "shelf",
    label: "Shelf",
    type: "text",
    value: (c) => c.shelf,
    groupable: true,
  },
];

/** The cards in data order, then grouped by shelf (one grid per section). */
const VIEWS: readonly DataViewLockedView[] = [
  {
    id: "all",
    name: "All",
    icon: symbol("grid-view"),
    view: { type: "gallery" },
  },
  {
    id: "by-shelf",
    name: "By shelf",
    icon: symbol("apps"),
    view: {
      type: "gallery",
      groupBy: { fieldId: "shelf", groupingId: "value" },
    },
  },
];

const MANY = defineDataView("primitives.data-view.gallery.exhibit.many");

/**
 * A gallery over the windowing threshold (60 cards): lines of cards mount as
 * they scroll in. A click selects a card (the ring) — the arrow keys walk
 * them, Home / End reach the ends (e2e/grid-arrow-keys.ts).
 */
export default function GalleryManyExhibit(): ReactNode {
  const [selected, setSelected] = useState<string | undefined>(undefined);
  return (
    <DataView<Card>
      rows={ROWS}
      fields={FIELDS}
      rowKey={(c) => c.id}
      storageKey={MANY}
      views={["gallery"]}
      defaultView="all"
      viewEdits={{ mode: "draft", home: "all", locked: VIEWS }}
      selectedRowId={selected}
      onRowActivate={(c) => setSelected(c.id)}
      emptyState="No cards."
    />
  );
}
