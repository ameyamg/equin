// What a part draws inside itself, compared child by child: the words, icons,
// painted boxes, controls and images it holds, where each sits in the part and
// how far from the one before it. A part's own box can match while its count
// sits 1.5px low and 3px from its label, or its icon is the wrong shape — this
// is the reading that sees it.
//
// The page reads a part's drawn children (the kit in page-kit.ts): a walk of
// its subtree in document order that stops at each thing that DRAWS — a text
// run, an icon (an svg, or a ligature glyph of an icon font), an image, a form
// control, or an element that paints a box of its own (fill, border, shadow).
// A painted box is one child, not walked into: what it holds is its own part.
// Pure wrappers are walked through, so the app's extra <div>s and the mock's
// bare spans read the same.
//
// The two lists are paired by kind (longest common subsequence), so an icon
// the app draws and the mock does not is one "only in app" row, not a shift
// that misreads every child after it.

import {
  compareValue,
  fmtNum,
  type MetricRow,
  type RawColor,
  type Tolerance,
} from "./values";

export type ChildKind = "text" | "icon" | "box" | "control" | "image";

/** An icon as drawn: its glyph and the style of its drawing. */
export interface IconReading {
  /** The Material name, kebab-case (`smart-toy`), or `(svg)` for an unnamed drawing. */
  glyph: string;
  /** Family and shape: `material rounded`, `material default`, `lucide`, `(unknown)`. */
  style: string;
  /** `outline` / `filled`, or `(unknown)`. */
  fill: string;
  /** The drawing's weight (Material's wght axis), 0 when unknown. */
  weight: number;
  /** The icon's size: an icon font's em, an svg's larger side. */
  size: number;
}

/** One drawn child, its box relative to the part's own border box. */
export interface ChildItem {
  kind: ChildKind;
  /** What it shows, for a reader: the words (clipped), the glyph, the tag. */
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** text: where the run's baseline stands, from the part's top. */
  baseline?: number;
  /** text: the run's own type and ink. */
  fontSize?: number;
  fontWeight?: number;
  color?: RawColor;
  /** box: its fill. */
  background?: RawColor;
  icon?: IconReading;
}

/** A part's drawn children, as the page read them. */
export interface ChildReading {
  /** The part's own size (its children's centre line is its middle). */
  w: number;
  h: number;
  items: ChildItem[];
  /** How many drawn children the walk found; only the first MAX_CHILDREN are read. */
  total: number;
}

/** A part with more drawn children than this is a container: map its children as parts. */
export const MAX_CHILDREN = 24;

/** What a child shows, for pairing: an icon's glyph, a run's words, a box's tag. */
const identity = (c: ChildItem): string => c.icon?.glyph ?? c.label;

/**
 * Pair two child lists in order: the common subsequence of their kinds that
 * pairs the most children, and among those the most with the same glyph or
 * words — so the mock's filter icon pairs with the app's filter icon, not
 * with a search glyph the app draws first. Returns index pairs (mock, app)
 * and what each side has alone.
 */
export function pairChildren(
  mock: readonly ChildItem[],
  app: readonly ChildItem[],
): {
  pairs: [number, number][];
  mockOnly: number[];
  appOnly: number[];
} {
  const n = mock.length;
  const m = app.length;
  // A same-kind pair scores PAIR, plus 1 when the two show the same thing.
  // PAIR exceeds the most bonuses any pairing can hold (min(n, m)), so one
  // more pair always wins over any number of same-identity bonuses.
  const PAIR = 2 * (n + m + 1);
  const score = (i: number, j: number): number =>
    mock[i]!.kind !== app[j]!.kind
      ? -1
      : PAIR + (identity(mock[i]!) === identity(app[j]!) ? 1 : 0);
  // best[i][j]: the best score pairing mock[i..] with app[j..].
  const best: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0),
  );
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const s = score(i, j);
      best[i]![j] = Math.max(
        best[i + 1]![j]!,
        best[i]![j + 1]!,
        s < 0 ? -1 : s + best[i + 1]![j + 1]!,
      );
    }
  }
  const pairs: [number, number][] = [];
  const mockOnly: number[] = [];
  const appOnly: number[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    const s = score(i, j);
    if (s >= 0 && best[i]![j] === s + best[i + 1]![j + 1]!) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (best[i]![j] === best[i + 1]![j]) {
      mockOnly.push(i++);
    } else {
      appOnly.push(j++);
    }
  }
  while (i < n) mockOnly.push(i++);
  while (j < m) appOnly.push(j++);
  return { pairs, mockOnly, appOnly };
}

const overlaps = (a: ChildItem, b: ChildItem): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Laid over another child (a badge on a picture, a glyph over an input): it
 * overlaps one drawn before it on both axes. An overlay is placed by its
 * inset from the part's edges, not by a gap from its neighbour.
 */
export function overlays(items: readonly ChildItem[]): boolean[] {
  return items.map((c, i) => items.slice(0, i).some((p) => overlaps(c, p)));
}

/** Every child that flows (not an overlay) shares one line. */
export function oneRow(items: readonly ChildItem[]): boolean {
  if (items.length === 0) return true;
  const top = Math.max(...items.map((c) => c.y));
  const bottom = Math.min(...items.map((c) => c.y + c.h));
  return top < bottom;
}

/**
 * The gap from the flowing child before (overlays skipped): horizontal when
 * the two share a line (their vertical spans overlap), else vertical. Null for
 * the first flowing child.
 */
export function gapBefore(
  items: readonly ChildItem[],
  i: number,
  over: readonly boolean[] = overlays(items),
): { axis: "x" | "y"; px: number } | null {
  const cur = items[i];
  let k = i - 1;
  while (k >= 0 && over[k]) k--;
  const prev = items[k];
  if (!prev || !cur) return null;
  const sameLine = cur.y < prev.y + prev.h && prev.y < cur.y + cur.h;
  return sameLine
    ? { axis: "x", px: round(cur.x - (prev.x + prev.w)) }
    : { axis: "y", px: round(cur.y - (prev.y + prev.h)) };
}

const round = (n: number): number => Math.round(n * 100) / 100;

/** The least gap read as a spacer's (with the part's own height): see compareChildren. */
const SPACER_MIN_PX = 32;

const kindsText = (items: readonly ChildItem[]): string =>
  items.length === 0 ? "(none)" : items.map((c) => c.kind).join(" ");

const describeChild = (c: ChildItem): string =>
  c.kind === "icon" && c.icon
    ? `icon ${c.icon.glyph}`
    : c.kind === "text"
      ? `text "${c.label}"`
      : `${c.kind} ${c.label}`;

/**
 * The rows comparing one part's drawn children: the kinds in order (one row,
 * off when the sequences differ), what each side draws alone, and per paired
 * child its place (leading inset, gap from the child before, offset from the
 * part's centre line when both sides lay their children on one line) and what
 * it is (a text run's size, weight and ink; an icon's size, glyph, style,
 * fill, weight and ink; a painted box's size and fill; a control's height).
 */
export function compareChildren(
  part: string,
  key: string,
  mock: ChildReading,
  app: ChildReading,
  tol: Tolerance,
): MetricRow[] {
  const rows: MetricRow[] = [];
  const kinds = compareValue(
    "text",
    kindsText(mock.items),
    kindsText(app.items),
    tol,
    key,
  );
  rows.push({ part, key, prop: "children", ...kinds });
  for (const [side, reading] of [
    ["mock", mock],
    ["app", app],
  ] as const) {
    if (reading.total > reading.items.length) {
      rows.push({
        part,
        key,
        prop: `children (${side})`,
        mock: side === "mock" ? `${reading.total} drawn` : "",
        app: side === "app" ? `${reading.total} drawn` : "",
        delta: `first ${reading.items.length}`,
        ok: true,
        unread: true,
      });
    }
  }
  const { pairs, mockOnly, appOnly } = pairChildren(mock.items, app.items);
  for (const i of mockOnly) {
    const c = mock.items[i]!;
    rows.push({
      part,
      key: `${key} › ${describeChild(c)}`,
      prop: "only in mock",
      mock: describeChild(c),
      app: "—",
      delta: "≠",
      ok: false,
    });
  }
  for (const j of appOnly) {
    const c = app.items[j]!;
    rows.push({
      part,
      key: `${key} › ${describeChild(c)}`,
      prop: "only in app",
      mock: "—",
      app: describeChild(c),
      delta: "≠",
      ok: false,
    });
  }
  const mockOver = overlays(mock.items);
  const appOver = overlays(app.items);
  const flowing = (items: readonly ChildItem[], over: readonly boolean[]) =>
    items.filter((_, k) => !over[k]);
  const bothOneRow =
    oneRow(flowing(mock.items, mockOver)) &&
    oneRow(flowing(app.items, appOver));
  const pairedTo = new Map(pairs);
  const prevFlowing = (over: readonly boolean[], i: number): number => {
    let k = i - 1;
    while (k >= 0 && over[k]) k--;
    return k;
  };
  const prevPaired = (i: number, j: number): boolean => {
    const pm = prevFlowing(mockOver, i);
    const pa = prevFlowing(appOver, j);
    return pm >= 0 && pa >= 0 && pairedTo.get(pm) === pa;
  };
  let firstFlowing = true;
  pairs.forEach(([i, j], n) => {
    const mc = mock.items[i]!;
    const ac = app.items[j]!;
    const sub = `${key} › ${n + 1} ${describeChild(mc)}`;
    const row = (
      prop: string,
      kind: Parameters<typeof compareValue>[0],
      mv: number | string | RawColor,
      av: number | string | RawColor,
    ): void => {
      rows.push({
        part,
        key: sub,
        prop,
        ...compareValue(kind, mv, av, tol, sub),
      });
    };
    if (mockOver[i] || appOver[j]) {
      if (mockOver[i] !== appOver[j]) {
        row(
          "placed",
          "text",
          mockOver[i] ? "over" : "in flow",
          appOver[j] ? "over" : "in flow",
        );
      }
      // Inset from the edge it sits nearer to on the mock (a badge in the
      // top-left corner: its left and top), the same edge on the app.
      const left = mc.x + mc.w / 2 <= mock.w / 2;
      const top = mc.y + mc.h / 2 <= mock.h / 2;
      row(
        left ? "inset-left" : "inset-right",
        "px",
        round(left ? mc.x : mock.w - mc.x - mc.w),
        round(left ? ac.x : app.w - ac.x - ac.w),
      );
      row(
        top ? "inset-top" : "inset-bottom",
        "px",
        round(top ? mc.y : mock.h - mc.y - mc.h),
        round(top ? ac.y : app.h - ac.y - ac.h),
      );
    } else {
      if (firstFlowing) {
        // The leading inset: where the first drawn thing starts in the part.
        row("x", "px", round(mc.x), round(ac.x));
        if (!bothOneRow) row("y", "px", round(mc.y), round(ac.y));
      } else if (!prevPaired(i, j)) {
        // The child before it on one side is drawn on that side only (its own
        // "only in" row): the two gaps would be measured from different
        // things, a second ✗ for one difference.
      } else {
        const mg = gapBefore(mock.items, i, mockOver);
        const ag = gapBefore(app.items, j, appOver);
        // A gap wider than the part is tall is a spacer's (a flex-grown name
        // pushing a price to the end): it follows the words before it, so
        // the child is placed by its inset from the far edge instead.
        const spacer = (g: { axis: "x" | "y"; px: number } | null, h: number) =>
          g !== null && g.axis === "x" && g.px > Math.max(h, SPACER_MIN_PX);
        if (spacer(mg, mock.h) && spacer(ag, app.h)) {
          row(
            "inset-right",
            "px",
            round(mock.w - mc.x - mc.w),
            round(app.w - ac.x - ac.w),
          );
        } else if (mg && ag) {
          if (mg.axis === ag.axis) row(`gap-${mg.axis}`, "px", mg.px, ag.px);
          else {
            row(
              "gap",
              "text",
              `${fmtNum(mg.px)} along ${mg.axis}`,
              `${fmtNum(ag.px)} along ${ag.axis}`,
            );
          }
        }
      }
      firstFlowing = false;
      if (bothOneRow) {
        // Off the part's centre line: a count sitting 1.5px low.
        row(
          "dy",
          "px",
          round(mc.y + mc.h / 2 - mock.h / 2),
          round(ac.y + ac.h / 2 - app.h / 2),
        );
        // Words after words: where this run stands against the run before
        // it. Centres say nothing here — an 11px count centred beside a
        // 13px label has the same centre either way, and its baseline 2px
        // above the label's (a superscript) read "dy ok"
        // (task-1796854680-4yrpoe). 0 = one baseline.
        const pm = prevFlowing(mockOver, i);
        const pa = prevFlowing(appOver, j);
        const mp = mock.items[pm];
        const ap = app.items[pa];
        if (
          prevPaired(i, j) &&
          mc.kind === "text" &&
          mp?.kind === "text" &&
          mc.baseline !== undefined &&
          ac.baseline !== undefined &&
          mp.baseline !== undefined &&
          ap?.baseline !== undefined
        ) {
          row(
            "baseline",
            "px",
            round(mc.baseline - mp.baseline),
            round(ac.baseline - ap.baseline),
          );
        }
      }
    }
    if (mc.kind === "text") {
      row("font-size", "px", mc.fontSize ?? 0, ac.fontSize ?? 0);
      row("font-weight", "weight", mc.fontWeight ?? 0, ac.fontWeight ?? 0);
      if (mc.color && ac.color) row("color", "color", mc.color, ac.color);
    } else if (mc.kind === "icon" && mc.icon && ac.icon) {
      const mi = mc.icon;
      const ai = ac.icon;
      row("icon-size", "px", mi.size, ai.size);
      const named = (
        prop: string,
        mv: string,
        av: string,
        unknown: string,
      ): void => {
        if (mv === unknown || av === unknown) {
          rows.push({
            part,
            key: sub,
            prop,
            mock: mv,
            app: av,
            delta: "?",
            ok: true,
            unread: true,
          });
        } else row(prop, "text", mv, av);
      };
      named("icon-glyph", mi.glyph, ai.glyph, "(svg)");
      named("icon-style", mi.style, ai.style, "(unknown)");
      named("icon-fill", mi.fill, ai.fill, "(unknown)");
      if (mi.weight === 0 || ai.weight === 0) {
        rows.push({
          part,
          key: sub,
          prop: "icon-weight",
          mock: mi.weight === 0 ? "(unknown)" : fmtNum(mi.weight),
          app: ai.weight === 0 ? "(unknown)" : fmtNum(ai.weight),
          delta: "?",
          ok: true,
          unread: true,
        });
      } else row("icon-weight", "weight", mi.weight, ai.weight);
      if (mc.color && ac.color) row("color", "color", mc.color, ac.color);
    } else if (mc.kind === "box") {
      row("width", "px", round(mc.w), round(ac.w));
      row("height", "px", round(mc.h), round(ac.h));
      if (mc.background && ac.background) {
        row("background-color", "color", mc.background, ac.background);
      }
    } else if (mc.kind === "control") {
      row("height", "px", round(mc.h), round(ac.h));
    }
    // An image is content: only its place is compared.
  });
  return rows;
}
