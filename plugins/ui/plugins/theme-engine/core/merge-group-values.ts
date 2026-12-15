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
 * A field's `tunedDarkDefault` is its dark base while the token it is tuned
 * for (`forDefaultOf`) resolves to that token's dark default; while it holds
 * any other value, the field's base is its `darkDefault`. Decided once, on
 * the values every layer folds to, so which layer set what never matters; a
 * layer that sets the field itself wins.
 *
 * Takes every layer at once (root first, the theme's own last) so no caller
 * can apply the tuned rule to a partial fold. Only non-empty (`!== ""`)
 * values are applied: an empty value never blanks an inherited one.
 */
export type GroupLayer = {
  light?: Record<string, string>;
  dark?: Record<string, string>;
};

export function mergeGroupValues(
  schema: TokenGroupSchema,
  layers: readonly GroupLayer[],
): { light: Record<string, string>; dark: Record<string, string> } {
  const light: Record<string, string> = {};
  const dark: Record<string, string> = {};
  for (const [k, field] of Object.entries(schema)) {
    light[k] = field.default;
    dark[k] = field.darkDefault ?? field.default;
  }
  const darkDefaults = { ...dark };

  const setDark = new Set<string>();
  for (const layer of layers) {
    for (const [k, v] of Object.entries(layer.light ?? {})) {
      if (v !== "") light[k] = v;
    }
    for (const [k, v] of Object.entries(layer.dark ?? {})) {
      if (v !== "") {
        dark[k] = v;
        setDark.add(k);
      }
    }
  }

  for (const [k, field] of Object.entries(schema)) {
    const tuned = field.tunedDarkDefault;
    if (tuned === undefined || setDark.has(k)) continue;
    if (dark[tuned.forDefaultOf] === darkDefaults[tuned.forDefaultOf]) {
      dark[k] = tuned.value;
    }
  }

  return { light, dark };
}
