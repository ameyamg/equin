import type { Dirent } from "node:fs";
import { basename, isAbsolute, join, relative } from "node:path";
import { readdir, realpath } from "@plugins/packages/plugins/timed-fs/core";
import { ignoredPaths } from "@plugins/infra/plugins/git/plugins/checkout-watch/server";
import {
  fileExplorerGitIgnored,
  GIT_IGNORED_MAX_NAMES,
  GIT_IGNORED_MAX_PATHS,
  type GitIgnored,
} from "../../shared/resources";

/** `dir` joined under the checkout, refused when it is not a folder below it. */
export function folderIn(root: string, dir: string): string {
  if (dir === "") return root;
  if (
    isAbsolute(dir) ||
    dir.split("/").some((seg) => seg === ".." || seg === "." || seg === "")
  ) {
    throw fileExplorerGitIgnored.refuse(
      "invalid-path",
      `Not a folder path relative to the checkout: ${JSON.stringify(dir)}`,
    );
  }
  return join(root, dir);
}

const byName = (a: Dirent, b: Dirent) =>
  a.name < b.name ? -1 : a.name > b.name ? 1 : 0;

/**
 * The folder's entries, the first `GIT_IGNORED_MAX_NAMES` in name order — the
 * entries a listing of it shows. `.git` is never one git judges.
 */
async function entriesOf(abs: string): Promise<Dirent[]> {
  const dirents = await readdir(abs, { withFileTypes: true });
  return dirents
    .filter((d) => d.name !== ".git")
    .sort(byName)
    .slice(0, GIT_IGNORED_MAX_NAMES);
}

/** The asked folder's entries; a folder that is not there is refused. */
async function askedEntries(abs: string): Promise<Dirent[]> {
  try {
    return await entriesOf(abs);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") {
      throw fileExplorerGitIgnored.refuse("missing", `No such folder: ${abs}`);
    }
    throw err;
  }
}

/**
 * A subfolder's entries, for its row's item count. One that went away or
 * cannot be read holds nothing git could judge — its row says so from its
 * own peek, and the folder watch re-pushes.
 */
async function subfolderEntries(abs: string): Promise<Dirent[]> {
  try {
    return await entriesOf(abs);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR" || code === "EACCES") return [];
    throw err;
  }
}

/**
 * Whether the folder lies beyond a symbolic link inside the checkout: git
 * reads nothing past one (`git status` never descends, check-ignore refuses
 * the path), so nothing there is ignored. `root` is git's toplevel, its
 * symlinks already resolved.
 */
async function beyondSymlink(root: string, abs: string): Promise<boolean> {
  return abs !== root && (await realpath(abs)) !== abs;
}

/**
 * The paths git ignores among the entries of the checkout folder `dir`
 * (relative to `root`) and among the entries of each of its subfolders —
 * what a listing of the folder shows: its rows, each collapsed folder's item
 * count, and an expanded subfolder's rows before its own answer lands. Paths
 * are relative to `dir`; what lies below an ignored folder is not listed (it
 * is ignored by prefix). Two rounds — the folder's entries, then the entries
 * of the subfolders git does not ignore — each one `ignoredPaths`
 * (checkout-watch: one `git check-ignore`, plus one `git ls-files` when some
 * path matched). The cost of what the browser
 * shows, never a walk of the tree.
 */
export async function readIgnoredEntries(
  root: string,
  dir: string,
): Promise<GitIgnored> {
  const abs = folderIn(root, dir);
  const entries = await askedEntries(abs);
  if (await beyondSymlink(root, abs)) return { paths: [], truncated: false };
  const rel = (path: string) => (dir === "" ? path : `${dir}/${path}`);
  const top = await ignoredPaths(
    root,
    entries.map((e) => rel(e.name)),
  );
  // A symlinked folder is no directory entry here: git never descends one.
  const subfolders = entries.filter(
    (e) => e.isDirectory() && !top.has(rel(e.name)),
  );
  const below = (
    await Promise.all(
      subfolders.map(async (sub) =>
        (await subfolderEntries(join(abs, sub.name))).map(
          (e) => `${sub.name}/${e.name}`,
        ),
      ),
    )
  ).flat();
  const second = await ignoredPaths(root, below.map(rel));
  // The folder's own entries first: a cut drops subfolder entries only.
  const paths = [
    ...entries.map((e) => e.name).filter((n) => top.has(rel(n))),
    ...below.filter((p) => second.has(rel(p))),
  ];
  return {
    paths: paths.slice(0, GIT_IGNORED_MAX_PATHS),
    truncated: paths.length > GIT_IGNORED_MAX_PATHS,
  };
}

/**
 * Whether an event heard by the watch of the folder `abs`'s tree can move its
 * answer — which NAMES of the folder and of its subfolders git ignores. An
 * entry appearing or going there can (a rename is both). A rewrite of a
 * subfolder's entry cannot: its name and kind stand (an `update` is the same
 * path before and after the batch). The folder's own entries keep theirs,
 * since the watcher folds a delete-then-create of one name into an `update`
 * whatever its kind, and a file turned into an empty folder flips a `foo/`
 * pattern. A `.gitignore` is always heard: the checkout watch drops a path git
 * ignores, and a `.gitignore` its own rules ignore (`*`, as tools write them)
 * is still read by git. Nothing inside a git dir can — a `.git` entry is
 * never one judged, and the git state that moves the ignore rules (the index,
 * `info/exclude`, the config) is heard through the checkout watch
 * ({@link movesIgnoreRules}). A main checkout's `.git` lies in its root's
 * tree, so without that every git command any process ran in the repo (a
 * `packed-refs.lock`, `FETCH_HEAD`) re-ran this read for the root folder for
 * an equal answer (report-1796902320-0pow39).
 */
export function movesIgnoredEntries(
  abs: string,
  event: { path: string; type: "create" | "update" | "delete" },
): boolean {
  const r = relative(abs, event.path);
  // The folder itself appearing, going or changing kind: its answer becomes
  // a refusal or a read.
  if (r === "") return true;
  if (r.startsWith("..") || isAbsolute(r)) return false;
  const segments = r.split("/");
  if (segments.length > 2 || segments.includes(".git")) return false;
  return (
    event.type !== "update" ||
    segments.length === 1 ||
    segments[1] === ".gitignore"
  );
}

/**
 * The entries of a git dir that move nothing git's ignore rules read: refs
 * (what a branch points at), HEAD, `packed-refs` (rewritten whenever a packed
 * branch is deleted) and `shallow`. `check-ignore` and `ls-files` read the
 * index, `info/exclude` and the config only.
 */
const NOT_IGNORE_STATE = new Set(["HEAD", "packed-refs", "shallow"]);

/** Whether a checkout change can move what git ignores. */
export function movesIgnoreRules(change: {
  path: string;
  area: "worktree" | "git";
  ref?: string;
}): boolean {
  // The git dir: `info/exclude`, the config (`core.excludesFile`), and the
  // index (a `git add -f` or `rm --cached` makes a path tracked or not). A
  // `.gitignore` anywhere above.
  if (change.area === "git") {
    return (
      change.ref === undefined && !NOT_IGNORE_STATE.has(basename(change.path))
    );
  }
  return basename(change.path) === ".gitignore";
}
