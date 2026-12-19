import {
  composite,
  contrastRatio,
  liftToContrast,
  parseColor,
  type Rgba,
} from "./color";
import {
  CONTRAST_FLOOR_RATIO,
  type ContrastFloor,
  type TokenGroupSpec,
} from "./define-token-group";
import type { MergedGroupValues } from "./merge-group-values";

export type Scheme = "light" | "dark";

/**
 * A floored token that does not read on its surfaces, and why it was left so:
 *
 * - `set-below-floor` — the theme set it itself; its value is kept as written.
 * - `unreachable` — no lightness reads on every surface (surfaces on both
 *   sides of it); the value is kept.
 * - `unmeasurable` — the token or none of its surfaces is a colour this
 *   engine reads (`currentColor`, a translucent surface); the value is kept.
 */
export interface ContrastMiss {
  reason: "set-below-floor" | "unreachable" | "unmeasurable";
  groupId: string;
  token: string;
  scheme: Scheme;
  floor: ContrastFloor;
  /** The value painted. */
  value: string;
  /** Its contrast on the surface it reads worst on, when measurable. */
  ratio?: number;
  /** That surface's var. */
  worstOn?: string;
}

/**
 * Enforce every token's `contrastFloor` on a resolved theme, per scheme.
 *
 * - A value the theme set itself is kept as written; under its floor, it is
 *   a miss (`set-below-floor`).
 * - The values it did not set are a group's DESIGNED set for this scheme. When
 *   some miss on the theme's surfaces and the schema's set for the OTHER
 *   scheme misses on fewer, the group takes that set: a theme that paints dark
 *   surfaces in its light scheme (a dark-only app) wears the dark defaults as
 *   designed, all of them, so a ramp stays a ramp rather than its light steps
 *   squeezed onto one lightness.
 * - Each still missing is moved in lightness, hue kept, by the least amount
 *   that reads on all its surfaces (`oklch(…)`), or reported (`unreachable`).
 *
 * Reads every group's values at once, since a floor's surfaces (`--card`) and
 * what a value refers to (`var(--primary)`) may sit in other groups. Surfaces
 * are never floored themselves, so the order tokens are visited in does not
 * matter.
 */
export function applyContrastFloors(
  groups: readonly TokenGroupSpec[],
  merged: Record<string, MergedGroupValues>,
): { values: Record<string, GroupSchemeValues>; misses: ContrastMiss[] } {
  const values: Record<string, GroupSchemeValues> = {};
  for (const g of groups) {
    const m = merged[g.id]!;
    values[g.id] = { light: { ...m.light }, dark: { ...m.dark } };
  }
  assertNoFlooredSurface(groups);
  const misses: ContrastMiss[] = [];
  for (const scheme of ["light", "dark"] as const) {
    const byVar = new Map<string, string>();
    for (const g of groups) {
      for (const [key, name] of Object.entries(g.vars)) {
        byVar.set(name, merged[g.id]![scheme][key]!);
      }
    }
    const lookup = (name: string) => byVar.get(name);
    for (const g of groups) {
      const out = values[g.id]![scheme];
      const floored: Floored[] = [];
      for (const [token, field] of Object.entries(g.schema)) {
        const floor = field.contrastFloor;
        if (floor === undefined) continue;
        // A layer laid over every surface (a pressed button's tint): what the
        // colour is read against is that layer composited on each surface.
        // A layer this engine cannot read leaves no surface: unmeasurable.
        const layer =
          floor.over === undefined
            ? undefined
            : parseColor(`var(${floor.over})`, lookup);
        const surfaces = floor.against
          .map((name) => ({ name, color: parseColor(`var(${name})`, lookup) }))
          .filter(
            (x): x is { name: `--${string}`; color: Rgba } =>
              x.color !== undefined &&
              x.color.a >= 1 &&
              (floor.over === undefined || layer !== undefined),
          )
          .map((x) =>
            layer === undefined
              ? x
              : { ...x, color: composite(layer, x.color) },
          );
        floored.push({
          token,
          floor,
          surfaces,
          min: CONTRAST_FLOOR_RATIO[floor.role],
          set: merged[g.id]!.set[scheme].has(token),
          other:
            scheme === "light"
              ? (field.darkDefault ?? field.default)
              : field.default,
        });
      }
      if (floored.length === 0) continue;

      const unset = floored.filter((f) => !f.set);
      const missing = (pick: (f: Floored) => string) =>
        unset.filter((f) => !reads(pick(f), f, lookup)).length;
      if (missing((f) => f.other) < missing((f) => out[f.token]!)) {
        for (const f of unset) out[f.token] = f.other;
      }

      for (const f of floored) {
        const value = out[f.token]!;
        const base = {
          groupId: g.id,
          token: f.token,
          scheme,
          floor: f.floor,
          value,
        };
        const fg = parseColor(value, lookup);
        if (fg === undefined || f.surfaces.length === 0) {
          misses.push({ ...base, reason: "unmeasurable" });
          continue;
        }
        const worst = worstSurface(fg, f.surfaces);
        if (worst.ratio >= f.min) continue;
        const lifted = f.set
          ? undefined
          : liftToContrast(
              fg,
              f.surfaces.map((x) => x.color),
              f.min,
            );
        if (lifted === undefined) {
          misses.push({
            ...base,
            reason: f.set ? "set-below-floor" : "unreachable",
            ratio: worst.ratio,
            worstOn: worst.name,
          });
          continue;
        }
        out[f.token] = lifted.css;
      }
    }
  }
  return { values, misses };
}

/**
 * No flaw: a floor reads its surfaces' MERGED values, so a surface that is
 * itself floored would be measured before its own lift — the result would
 * depend on which was visited first. Asserted rather than ordered: no token
 * is both drawn on a surface and one.
 */
function assertNoFlooredSurface(groups: readonly TokenGroupSpec[]): void {
  const floored = new Set<string>();
  for (const g of groups) {
    for (const [k, f] of Object.entries(g.schema)) {
      if (f.contrastFloor !== undefined) floored.add(g.vars[k]!);
    }
  }
  for (const g of groups) {
    for (const [k, f] of Object.entries(g.schema)) {
      const floor = f.contrastFloor;
      const surface =
        floor === undefined
          ? undefined
          : [
              ...floor.against,
              ...(floor.over === undefined ? [] : [floor.over]),
            ].find((v) => floored.has(v));
      if (surface !== undefined) {
        throw new Error(
          `contrast floors: ${g.id}.${k} is drawn on ${surface}, which is itself floored — a floored token is never a surface`,
        );
      }
    }
  }
}

type GroupSchemeValues = {
  light: Record<string, string>;
  dark: Record<string, string>;
};

interface Floored {
  token: string;
  floor: ContrastFloor;
  /** Its surfaces that are opaque colours this engine reads. */
  surfaces: { name: `--${string}`; color: Rgba }[];
  min: number;
  /** Set by the theme in this scheme. */
  set: boolean;
  /** The schema's value for the other scheme. */
  other: string;
}

function reads(
  value: string,
  f: Floored,
  lookup: (n: string) => string | undefined,
): boolean {
  const c = parseColor(value, lookup);
  return (
    c !== undefined &&
    f.surfaces.length > 0 &&
    worstSurface(c, f.surfaces).ratio >= f.min
  );
}

function worstSurface(
  fg: Rgba,
  surfaces: readonly { name: string; color: Rgba }[],
): { name: string; ratio: number } {
  let worst = { name: surfaces[0]!.name, ratio: Infinity };
  for (const x of surfaces) {
    const ratio = contrastRatio(fg, x.color);
    if (ratio < worst.ratio) worst = { name: x.name, ratio };
  }
  return worst;
}
