import { describe, expect, test } from "bun:test";
import {
  compareChildren,
  gapBefore,
  overlays,
  pairChildren,
  type ChildItem,
  type ChildReading,
} from "./children";
import { DEFAULT_TOLERANCE } from "./values";

const ink = (r: number, g: number, b: number, a = 1) => ({
  css: "",
  rgba: [r, g, b, a] as [number, number, number, number],
});

const text = (
  label: string,
  x: number,
  y: number,
  w: number,
  h: number,
  extra: Partial<ChildItem> = {},
): ChildItem => ({
  kind: "text",
  label,
  x,
  y,
  w,
  h,
  fontSize: 13,
  fontWeight: 400,
  color: ink(255, 255, 255),
  ...extra,
});

const icon = (
  glyph: string,
  x: number,
  style = "material rounded",
): ChildItem => ({
  kind: "icon",
  label: glyph,
  x,
  y: 7,
  w: 16,
  h: 16,
  color: ink(160, 160, 170),
  icon: { glyph, style, fill: "outline", weight: 400, size: 16 },
});

const reading = (items: ChildItem[], w = 80, h = 30): ChildReading => ({
  w,
  h,
  items,
  total: items.length,
});

const off = (rows: ReturnType<typeof compareChildren>) =>
  rows.filter((r) => !r.ok).map((r) => `${r.key} ${r.prop}`);

describe("pairChildren", () => {
  test("an icon one side draws alone is one unpaired child, not a shift", () => {
    const mock = [text("Nano", 0, 0, 40, 16), text("$0.03", 50, 0, 30, 16)];
    const app = [icon("neurology", 0), ...mock];
    expect(pairChildren(mock, app)).toEqual({
      pairs: [
        [0, 1],
        [1, 2],
      ],
      mockOnly: [],
      appOnly: [0],
    });
  });
  test("same-kind children pair by what they show first", () => {
    const mock = [icon("filter-list", 0), icon("swap-vert", 30)];
    const app = [
      icon("search", 0),
      icon("filter-list", 30),
      icon("swap-vert", 60),
    ];
    expect(pairChildren(mock, app).pairs).toEqual([
      [0, 1],
      [1, 2],
    ]);
  });
});

describe("geometry", () => {
  test("a badge over a picture is an overlay, and gaps skip it", () => {
    const items: ChildItem[] = [
      { kind: "image", label: "img", x: 0, y: 0, w: 200, h: 120 },
      { kind: "box", label: "span.badge", x: 7, y: 7, w: 22, h: 22 },
    ];
    expect(overlays(items)).toEqual([false, true]);
  });
  test("the gap is horizontal on a shared line, vertical across lines", () => {
    const row = [text("All", 12, 7, 20, 16), text("15", 38, 8, 12, 14)];
    expect(gapBefore(row, 1)).toEqual({ axis: "x", px: 6 });
    const column = [text("a", 0, 0, 20, 16), text("b", 0, 20, 20, 16)];
    expect(gapBefore(column, 1)).toEqual({ axis: "y", px: 4 });
  });
});

describe("compareChildren", () => {
  test("a count 1.5px low and 3px from its label is read off", () => {
    const mock = reading([
      text("All", 12, 7, 20, 16),
      text("15", 38, 8, 12, 14),
    ]);
    const app = reading([
      text("All", 12, 7, 20, 16),
      text("5", 35.2, 9.5, 8, 14),
    ]);
    expect(
      off(compareChildren("chip", "chip", mock, app, DEFAULT_TOLERANCE)),
    ).toEqual(['chip › 2 text "15" gap-x', 'chip › 2 text "15" dy']);
  });
  test("an icon's size, glyph, style and weight are each a row", () => {
    const mock = reading([icon("smart-toy", 4)], 22, 22);
    const big: ChildItem = {
      ...icon("auto-awesome", 3, "material default"),
      w: 16,
      icon: {
        glyph: "auto-awesome",
        style: "material default",
        fill: "outline",
        weight: 300,
        size: 16,
      },
    };
    mock.items[0]!.icon!.size = 14;
    const rows = compareChildren(
      "badge",
      "badge",
      mock,
      reading([big], 22, 22),
      DEFAULT_TOLERANCE,
    );
    expect(off(rows)).toEqual([
      "badge › 1 icon smart-toy x",
      "badge › 1 icon smart-toy icon-size",
      "badge › 1 icon smart-toy icon-glyph",
      "badge › 1 icon smart-toy icon-style",
      "badge › 1 icon smart-toy icon-weight",
    ]);
  });
  test("an unnamed svg is not readable, never a pass or a miss", () => {
    const mock = reading([
      {
        ...icon("(svg)", 4),
        icon: {
          glyph: "(svg)",
          style: "(unknown)",
          fill: "(unknown)",
          weight: 0,
          size: 16,
        },
      },
    ]);
    const app = reading([icon("close", 4)]);
    const rows = compareChildren("x", "x", mock, app, DEFAULT_TOLERANCE);
    expect(rows.filter((r) => r.unread).map((r) => r.prop)).toEqual([
      "icon-glyph",
      "icon-style",
      "icon-fill",
      "icon-weight",
    ]);
    expect(off(rows)).toEqual([]);
  });
  test("a dimmed ink is compared with its alpha", () => {
    const mock = reading([
      text("6", 10, 8, 8, 14, { color: ink(160, 160, 170, 0.7) }),
    ]);
    const app = reading([
      text("6", 10, 8, 8, 14, { color: ink(160, 160, 170, 1) }),
    ]);
    expect(
      off(compareChildren("n", "n", mock, app, DEFAULT_TOLERANCE)),
    ).toEqual(['n › 1 text "6" color']);
  });
  test("a price pushed to the end by a spacer is placed by its end inset", () => {
    const mock = reading(
      [text("Nano Banana 3", 30, 7, 90, 16), text("$0.03", 250, 7, 40, 16)],
      300,
    );
    const app = reading(
      [text("Nano Banana", 30, 7, 80, 16), text("$0.03", 250, 7, 40, 16)],
      300,
    );
    const rows = compareChildren("row", "row", mock, app, DEFAULT_TOLERANCE);
    expect(
      rows.find((r) => r.key.endsWith('"$0.03"') && r.prop === "inset-right")
        ?.ok,
    ).toBe(true);
    expect(off(rows)).toEqual([]);
  });
  test("children one side draws alone are off", () => {
    const rows = compareChildren(
      "head",
      "head",
      reading([icon("imagesmode", 0), text("Image Studio", 30, 7, 90, 16)]),
      reading([text("Image Studio", 30, 7, 90, 16)]),
      DEFAULT_TOLERANCE,
    );
    expect(off(rows)).toEqual([
      "head children",
      "head › icon imagesmode only in mock",
    ]);
  });
  test("a child after one drawn on one side only gets no second gap row", () => {
    const mock = reading(
      [icon("filter-list", 8), text("Filter", 30, 7, 30, 16)],
      120,
    );
    const app = reading(
      [
        icon("filter-list", 8),
        icon("expand-more", 30),
        text("Filter", 52, 7, 30, 16),
      ],
      120,
    );
    expect(
      off(compareChildren("tool", "tool", mock, app, DEFAULT_TOLERANCE)),
    ).toEqual(["tool children", "tool › icon expand-more only in app"]);
  });
});

describe("baseline: words after words", () => {
  // task-1796854680-4yrpoe: the group header "Today 15". The mock lays the
  // 11px count on the 13px label's baseline; the app centred both on the
  // row, so the count's box sat at the same centre while its baseline stood
  // 1.94px above the label's — a superscript the dy row passed.
  const part = (countBaseline: number, countY: number) =>
    reading(
      [
        text("Today", 0, 3, 38, 16, { baseline: 16 }),
        text("15", 46, countY, 14, 13, {
          fontSize: 11,
          baseline: countBaseline,
        }),
      ],
      80,
      22,
    );

  test("a count raised off the label's baseline is off, though centred alike", () => {
    const rows = compareChildren(
      "group",
      "group",
      part(16, 4.5),
      part(14.06, 4.5),
      DEFAULT_TOLERANCE,
    );
    expect(off(rows)).toEqual(['group › 2 text "15" baseline']);
    const dy = rows.find((r) => r.prop === "dy" && r.key.includes("15"));
    expect(dy?.ok).toBe(true);
  });

  test("one baseline on both sides is ok", () => {
    const rows = compareChildren(
      "group",
      "group",
      part(16, 4.5),
      part(16, 6.44),
      DEFAULT_TOLERANCE,
    );
    expect(rows.find((r) => r.prop === "baseline")?.ok).toBe(true);
  });
});
