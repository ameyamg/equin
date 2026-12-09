import { useState, type ReactNode } from "react";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { mulberry32 } from "@plugins/packages/plugins/seeded-random/core";
import {
  DataView,
  type FieldDef,
} from "@plugins/primitives/plugins/data-view/web";
import {
  defineDataView,
  type CoverContent,
  type DataViewId,
  type DataViewLockedView,
  type PropertyEntry,
} from "@plugins/primitives/plugins/data-view/core";

/**
 * Generated pictures for the masonry exhibits: each a small SVG (a two-stop
 * gradient, a sun and a horizon) at a size of its own, so the tiles show
 * every aspect ratio — portrait, square, landscape, panorama. No network, the
 * same set on every load.
 */
export interface Picture {
  id: string;
  title: string;
  prompt: string;
  createdAt: Date;
  width: number;
  height: number;
  src: string;
}

const SIZES: readonly [number, number][] = [
  [1024, 1024],
  [1536, 1024],
  [1024, 1536],
  [1792, 1024],
  [1024, 1792],
  [1200, 900],
  [900, 1200],
  [2048, 768],
];

const SUBJECTS = [
  "Lighthouse on a cliff",
  "Fox in the snow",
  "Paper boat",
  "Ceramic mug on linen",
  "Treehouse at golden hour",
  "Island map",
  "Desert road",
  "Koi pond",
  "Night market",
  "Glass greenhouse",
  "Mountain lake",
  "Tram in the rain",
];
const STYLES = [
  "watercolor",
  "flat vector",
  "isometric",
  "studio light",
  "film grain",
  "pastel",
];

const DAY = 86_400_000;

function svg(w: number, h: number, rand: () => number): string {
  const hue = Math.floor(rand() * 360);
  const hue2 = (hue + 40 + Math.floor(rand() * 80)) % 360;
  const sx = Math.round(w * (0.2 + rand() * 0.6));
  const sy = Math.round(h * (0.15 + rand() * 0.35));
  const r = Math.round(Math.min(w, h) * (0.06 + rand() * 0.1));
  const horizon = Math.round(h * (0.55 + rand() * 0.25));
  const body =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="hsl(${hue} 70% 62%)"/>` +
    `<stop offset="1" stop-color="hsl(${hue2} 60% 30%)"/></linearGradient></defs>` +
    `<rect width="${w}" height="${h}" fill="url(#g)"/>` +
    `<circle cx="${sx}" cy="${sy}" r="${r}" fill="hsl(${(hue + 180) % 360} 90% 85%)" opacity=".85"/>` +
    `<path d="M0 ${horizon} Q ${w / 3} ${horizon - h * 0.12} ${w / 2} ${horizon} T ${w} ${horizon - h * 0.05} V ${h} H 0 Z" fill="hsl(${hue2} 45% 18%)" opacity=".8"/>` +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(body)}`;
}

/** One picture, its size, subject and pixels drawn from `rand`. */
export function picture(
  id: string,
  createdAt: Date,
  rand: () => number,
): Picture {
  const [w, h] = SIZES[Math.floor(rand() * SIZES.length)]!;
  const subject = SUBJECTS[Math.floor(rand() * SUBJECTS.length)]!;
  const style = STYLES[Math.floor(rand() * STYLES.length)]!;
  return {
    id,
    title: subject,
    prompt: `${subject.toLowerCase()}, ${style}`,
    createdAt,
    width: w,
    height: h,
    // The picture's own pixels are a tenth of its declared size: the
    // aspect is what matters, and small SVGs keep thousands cheap.
    src: svg(Math.round(w / 10), Math.round(h / 10), rand),
  };
}

/** The exhibits' fixed clock: the by-day sections read the same in every screenshot. */
export const EXHIBIT_NOW = Date.UTC(2026, 11, 8, 18);

/** `count` pictures, newest first, spread over `days` days before now. */
export function pictures(count: number, days: number, seed = 1): Picture[] {
  const rand = mulberry32(seed);
  return Array.from({ length: count }, (_, i) =>
    picture(
      `p${i}`,
      new Date(EXHIBIT_NOW - (i / count) * days * DAY - 60_000),
      rand,
    ),
  );
}

export const PICTURE_FIELDS: FieldDef<Picture>[] = [
  {
    id: "title",
    label: "Title",
    type: "text",
    value: (p) => p.title,
    primary: true,
  },
  { id: "prompt", label: "Prompt", type: "text", value: (p) => p.prompt },
  {
    id: "createdAt",
    label: "Created",
    type: "date",
    value: (p) => p.createdAt,
  },
  { id: "width", label: "Width", type: "number", value: (p) => p.width },
  { id: "height", label: "Height", type: "number", value: (p) => p.height },
];

const coverOf = (p: Picture): CoverContent => ({
  kind: "image",
  src: p.src,
  alt: p.prompt,
});

/** The fields a tile's caption draws: the title, then the prompt. */
const PROPERTIES: PropertyEntry[] = [
  { id: "title" },
  { id: "prompt" },
  { id: "createdAt", hidden: true },
  { id: "width", hidden: true },
  { id: "height", hidden: true },
];

const SORT = [{ fieldId: "createdAt", direction: "desc" as const }];

/** One view per zoom stage, then the pictures grouped by day. */
const ZOOMS: readonly DataViewLockedView[] = [
  {
    id: "grid",
    name: "Grid",
    icon: symbol("dashboard"),
    view: { type: "masonry", zoom: 230, sort: SORT, properties: PROPERTIES },
  },
  {
    id: "large",
    name: "Large",
    icon: symbol("photo-size-select-large"),
    view: { type: "masonry", zoom: 400, sort: SORT, properties: PROPERTIES },
  },
  {
    id: "dense",
    name: "Dense",
    icon: symbol("apps"),
    view: { type: "masonry", zoom: 120, sort: SORT, properties: PROPERTIES },
  },
  {
    id: "sheet",
    name: "Contact sheet",
    icon: symbol("photo-size-select-small"),
    view: { type: "masonry", zoom: 76, sort: SORT, properties: PROPERTIES },
  },
  {
    id: "by-day",
    name: "By day",
    icon: symbol("calendar-today"),
    view: {
      type: "masonry",
      zoom: 200,
      sort: SORT,
      properties: PROPERTIES,
      groupBy: { fieldId: "createdAt", groupingId: "day" },
    },
  },
];

/**
 * A masonry over `rows`: each view a zoom stage (the Thumbnail size setting,
 * ⌘-scroll and pinch move it; edits are drafts — the exhibit writes no
 * config). A click selects a picture (the ring).
 */
export function PicturesExhibit({
  rows,
  storageKey,
  onActivate,
}: {
  rows: Picture[];
  storageKey: DataViewId;
  /** What a click on a picture does; absent, it selects it. */
  onActivate?: (p: Picture) => void;
}): ReactNode {
  const [selected, setSelected] = useState<string | undefined>(undefined);
  return (
    <DataView<Picture>
      rows={rows}
      fields={PICTURE_FIELDS}
      rowKey={(p) => p.id}
      storageKey={storageKey}
      views={["masonry"]}
      defaultView="grid"
      viewEdits={{ mode: "draft", home: "grid", locked: ZOOMS }}
      viewOptions={{ masonry: { size: { width: "width", height: "height" } } }}
      promotedSettings={["data-view.masonry-zoom"]}
      cover={coverOf}
      selectedRowId={selected}
      onRowActivate={onActivate ?? ((p) => setSelected(p.id))}
      emptyState="No pictures."
    />
  );
}

export const PICTURES = defineDataView(
  "primitives.data-view.masonry.exhibit.pictures",
);
export const LIVE = defineDataView("primitives.data-view.masonry.exhibit.live");
export const THOUSANDS = defineDataView(
  "primitives.data-view.masonry.exhibit.thousands",
);
