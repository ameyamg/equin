import type { Dep } from "../../deps";

/** Whether a reader may hold `dep`'s identity until one of its paths moves. */
export function identityHoldable(dep: Dep): boolean {
  return Array.isArray(dep.source.identityPaths);
}

/** The directory part of a glob before its first wildcard: `gateway` for `gateway/**\/*.go`. */
function staticDir(glob: string): string {
  const wild = glob.search(/[*?[{]/);
  const fixed = wild === -1 ? glob : glob.slice(0, wild);
  const slash = fixed.lastIndexOf("/");
  return slash === -1 ? "" : fixed.slice(0, slash);
}

/**
 * Whether a change reported at `path` can touch a file `glob` matches. A
 * file is matched by the glob; a directory moved or removed whole is often
 * reported by its own path alone, so a path is also a hit when it is an
 * ancestor of the glob's fixed directory, or lies under it where the glob
 * crosses directories (`**`). That over-matches a plain file under such a
 * directory — one extra derive, never a missed one.
 */
function touches(glob: string, matcher: Bun.Glob, path: string): boolean {
  if (matcher.match(path)) return true;
  const dir = staticDir(glob);
  if (dir === path || dir.startsWith(`${path}/`)) return true;
  return glob.includes("**") && (dir === "" || path.startsWith(`${dir}/`));
}

/**
 * The declared dependencies whose identity a change at these repo-relative
 * paths can move (`DepSource.identityPaths`). A dependency derived on every
 * read (`everyRead`) is never held, so it is never named.
 */
export function depsMovedBy(
  deps: readonly Dep[],
  paths: readonly string[],
): Dep[] {
  return deps.filter((dep) => {
    const globs = dep.source.identityPaths;
    if (!Array.isArray(globs)) return false;
    return globs.some((glob: string) => {
      const matcher = new Bun.Glob(glob);
      return paths.some((path) => touches(glob, matcher, path));
    });
  });
}
