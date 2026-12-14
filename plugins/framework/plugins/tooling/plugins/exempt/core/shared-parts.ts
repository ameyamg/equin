/**
 * The shared parts a `local-part` exemption may say it tried: every plugin with
 * a web barrel under the two umbrellas that own the shared UI vocabulary —
 * `primitives` (layout, surfaces, controls, DataView and its views) and `ui`
 * (icons, logo, themed regions). They are the umbrellas the spacing rules
 * exempt whole, because that is where spacing is owned. A part is named by its
 * plugin path (`primitives/css/grid`, `primitives/hover-reveal`,
 * `primitives/data-view/masonry`): one
 * name for a component (`Grid`), a hook-only part (hover-reveal) and a view
 * (DataView's masonry), each a folder an agent can open.
 *
 * Derived from the file set, never listed: a new primitive is a part on the
 * next build (`shared-parts.generated.ts`, held by `exempt:shared-parts-in-sync`).
 */
export const SHARED_PART_UMBRELLAS = ["primitives", "ui"] as const;

const BARREL =
  /^plugins\/((?:primitives|ui)(?:\/plugins\/[^/]+)+)\/web\/index\.tsx?$/;

/**
 * The shared part a repo-relative file path is the web barrel of
 * (`plugins/primitives/plugins/css/plugins/grid/web/index.ts` →
 * `primitives/css/grid`), or null. The umbrellas themselves are not parts.
 */
export function sharedPartOfBarrel(path: string): string | null {
  const m = BARREL.exec(path);
  if (m === null) return null;
  return m[1]!.split("/plugins/").join("/");
}

/** Every shared part among `paths` (repo-relative), sorted and unique. */
export function sharedPartsIn(paths: Iterable<string>): string[] {
  const parts = new Set<string>();
  for (const p of paths) {
    const part = sharedPartOfBarrel(p);
    if (part !== null) parts.add(part);
  }
  return [...parts].sort();
}

/** The git pathspecs whose matches hold every shared part's barrel (superset). */
export const SHARED_PART_BARREL_GLOBS = SHARED_PART_UMBRELLAS.map(
  (u) => `plugins/${u}/*/web/index.ts*`,
);
