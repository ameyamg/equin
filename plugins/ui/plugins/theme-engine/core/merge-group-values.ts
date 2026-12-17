import type { TokenGroupSchema } from "./define-token-group";

/**
 * Merge a token group's values for both color modes.
 *
 * The schema defaults are the base layer — a preset is a sparse override
 * layered on top, and config overrides win above that. This guarantees every
 * declared token var resolves even for sparse presets (e.g. tweakcn imports
 * that only carry colors): holes fall through to the schema default rather
 * than vanishing.
 *
 * The dark base is each field's `darkDefault` where it declares one, else its
 * `default` — so a group no theme mentions still paints its dark colours on a
 * dark page.
 *
 * Takes every layer at once (root first, the theme's own last). Only
 * non-empty (`!== ""`) values are applied: an empty value never blanks an
 * inherited one. `set` names the tokens some layer gave a value, per mode —
 * what a contrast floor keeps as written (`applyContrastFloors`).
 */
export type GroupLayer = {
  light?: Record<string, string>;
  dark?: Record<string, string>;
};

export interface MergedGroupValues {
  light: Record<string, string>;
  dark: Record<string, string>;
  set: { light: ReadonlySet<string>; dark: ReadonlySet<string> };
}

export function mergeGroupValues(
  schema: TokenGroupSchema,
  layers: readonly GroupLayer[],
): MergedGroupValues {
  const light: Record<string, string> = {};
  const dark: Record<string, string> = {};
  for (const [k, field] of Object.entries(schema)) {
    light[k] = field.default;
    dark[k] = field.darkDefault ?? field.default;
  }
  const setLight = new Set<string>();
  const setDark = new Set<string>();
  for (const layer of layers) {
    for (const [k, v] of Object.entries(layer.light ?? {})) {
      if (v !== "") {
        light[k] = v;
        setLight.add(k);
      }
    }
    for (const [k, v] of Object.entries(layer.dark ?? {})) {
      if (v !== "") {
        dark[k] = v;
        setDark.add(k);
      }
    }
  }
  return { light, dark, set: { light: setLight, dark: setDark } };
}
