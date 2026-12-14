import { defineFoldCheck } from "@plugins/framework/plugins/tooling/plugins/checks/core";
import {
  loadExemptions,
  type ResolvedExemption,
} from "@plugins/framework/plugins/tooling/plugins/exempt/core";
import { HAND_BUILT_SHAPES, type HandBuiltShapeId } from "../core";
import { handBuiltShapeFold, type ShapeHit } from "./hand-built-shape.scan";

/** The check's id; each shape is exempted on its own `<id>:<shape>`. */
export const NO_HAND_BUILT_SHAPE = "css:no-hand-built-shape" as const;

/** The exemptable id of one shape: `css:no-hand-built-shape:grid`, … */
export function shapeRuleId<S extends HandBuiltShapeId>(
  shape: S,
): `${typeof NO_HAND_BUILT_SHAPE}:${S}` {
  return `${NO_HAND_BUILT_SHAPE}:${shape}`;
}

const SHAPE_IDS = Object.keys(HAND_BUILT_SHAPES) as HandBuiltShapeId[];

/**
 * The shared parts each local part's file says it tried, by file: a local
 * part (of any rule) whose `tried` names a shape's part has made the claim
 * this check asks for — it weighed the part and says what it lacks, or the
 * task moving it there — and `css:local-part-tried-what-it-hand-builds` holds
 * that claim to the file. A local part names one file (the loader refuses a
 * directory), so the target is the file.
 */
export function triedPartsByFile(
  entries: readonly ResolvedExemption[],
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const e of entries) {
    if (e.kind !== "local-part") continue;
    out[e.target] = [...(out[e.target] ?? []), ...e.tried.map((t) => t.part)];
  }
  return out;
}

/** A stylesheet, or a module that may carry CSS strings. */
function isShapeSource(path: string): boolean {
  return (
    path.endsWith(".css") || (/\.tsx?$/.test(path) && !path.endsWith(".d.ts"))
  );
}

/**
 * `css:no-hand-built-shape` — no feature stylesheet, and no CSS string in a
 * feature module, builds a grid, a sideways scroller or a hover reveal: the
 * shapes `Grid`, `Scroll axis="x"` and `hover-reveal` draw
 * (`HAND_BUILT_SHAPES`, read by `findHandBuiltShapesInCss`). Each shape is
 * its own exemptable id (`css:no-hand-built-shape:grid`, `…:sideways-scroll`,
 * `…:hover-reveal`): `plugins/primitives` and `plugins/ui` own the shapes and
 * exempt themselves; an app not moved onto the parts yet carries a debt
 * entry (held by `surface-parts:debt-only-shrinks`); a component none of the
 * parts draws is a local part whose `tried` names the part — for this id or
 * for a spacing rule, the claim is the same and
 * `css:local-part-tried-what-it-hand-builds` holds it to the file.
 *
 * The class-name half is lint: `layout/no-adhoc-layout` refuses `grid*` and
 * `overflow-*` classes, `hover-reveal-safety/no-hand-hover-reveal` a class
 * set that hides at rest and shows on hover or focus-within.
 *
 * No flaw: a stylesheet is free text, so no API can stop a declaration from
 * being written; what feature CSS may not build is checked, as
 * `surface-parts:no-spacing-in-feature-css` checks its spacing.
 */
export const noHandBuiltShape = defineFoldCheck<
  null,
  ShapeHit[],
  Record<string, string[]>
>({
  id: NO_HAND_BUILT_SHAPE,
  // Like the lint rules: test and e2e files are not part of the app.
  outOfScope: ["test", "e2e"],
  description:
    'no feature stylesheet, or CSS string in a feature module, hand-builds a grid, a sideways scroller or a hover reveal (Grid, Scroll axis="x", hover-reveal draw them)',
  exemptable: {
    [shapeRuleId("grid")]:
      "hand-builds a grid in CSS (display: grid with tracks, grid-template*) — a primitive that owns it, a declared local part, or an app not moved onto <Grid> yet",
    [shapeRuleId("sideways-scroll")]:
      'hand-builds a sideways scroller in CSS (overflow-x, two-value overflow, x scroll snap) — a primitive that owns it, a declared local part, or an app not moved onto <Scroll axis="x"> yet',
    [shapeRuleId("hover-reveal")]:
      "hand-builds a hover reveal in CSS (opacity / visibility / display under a hovered or focus-within ancestor) — a primitive that owns it, a declared local part, or an app not moved onto hover-reveal yet",
  },
  context: () => null,
  files: (repo) => repo.under("plugins").filter(isShapeSource),
  // The local parts' claims: read from the manifests, never from the files.
  facts: async (ctx) =>
    triedPartsByFile(await loadExemptions(await ctx.repo())),
  fold: handBuiltShapeFold,
  async verdict(hits, { facts: tried }, ctx) {
    const exempt = new Map(
      await Promise.all(
        SHAPE_IDS.map(
          async (id) => [id, await ctx.exempt(shapeRuleId(id))] as const,
        ),
      ),
    );
    const offenders: string[] = [];
    for (const hit of hits) {
      const shape = HAND_BUILT_SHAPES[hit.shape];
      if (tried[hit.path]?.includes(shape.part) === true) continue;
      if (exempt.get(hit.shape)!.skips(hit.path)) continue;
      offenders.push(
        `${hit.path}:${hit.line} hand-builds ${shape.label} (${hit.text}) — ${shape.spelling}`,
      );
    }
    if (offenders.length === 0) return { ok: true };
    return {
      ok: false,
      message: `${offenders.length} hand-built shape(s) in feature CSS that a shared part draws:\n    ${offenders.sort().join("\n    ")}`,
      hint: 'Draw it with the part: <Grid minCellWidth> (primitives/css/grid), <Scroll axis="x"> (primitives/css/scroll), useHoverReveal() / hoverRevealGroup + hoverRevealTarget (primitives/hover-reveal) — or a DataView view, which draws a gallery, a masonry and a row\'s hover actions. Only a component none of them draws keeps its CSS, declared a local part in its plugin\'s exempt/index.ts whose `tried` names the part: `{ rule: "css:no-hand-built-shape:<shape>", paths: ["<file>"], kind: "local-part", part: "<Name>", tried: [{ part: "primitives/css/grid", lacks: "<what it does not do here>" }], reason }` (a local part the file already has, for the spacing rules, takes the `tried` entry instead).',
    };
  },
});
