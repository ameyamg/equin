import { renameSync } from "fs";
import { rm } from "fs/promises";
import { join } from "path";
import { randomUUID } from "crypto";
import { worktreeDataDir } from "@plugins/infra/plugins/paths/core";
import {
  asNamespace,
  isNamespace,
  type Namespace,
} from "@plugins/infra/plugins/namespace/core";
import {
  existsSync,
  readdirSync,
} from "@plugins/packages/plugins/timed-fs/core";
import { vitestModuleCacheDir } from "../data-dirs";

/**
 * Where vitest keeps this namespace's module cache (`--fsModuleCachePath`):
 * `<data root>/cache/vitest-modules/<namespace>`, outside the checkout.
 *
 * vitest's default, `<checkout>/node_modules/.vitest-cache`, is under the
 * checkout root, which main follows with one FSEvents stream per agent
 * worktree (`infra/git/checkout-watch`, everything under the root delivered,
 * `node_modules` dropped only in JS). Each cached module is written as a temp
 * dir, a file and a rename: a cold run of two jsdom files made 28,186 events
 * under the root in under a minute. Of the 37 "Events were dropped by the
 * FSEvents client" drops on main's agent-worktree streams (Dec 9–15), 36 fell
 * inside a test run in that worktree (35 of them a push's), and the main-slot
 * drops inside main's post-build test runs. Nobody reads those events.
 *
 * Kept per namespace, not shared: vitest's key holds the module's absolute
 * path and the root, so one checkout never hits another's entries. Removed
 * with its namespace by {@link pruneVitestModuleCaches}.
 */
export async function vitestModuleCachePath(slug: Namespace): Promise<string> {
  const dir = vitestModuleCacheDir.file(slug);
  let entries: number;
  try {
    entries = readdirSync(dir).length;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return dir;
    throw err;
  }
  // vitest never evicts: every edit of a module adds an entry, and a namespace
  // that lives for good (main's, shared by its slots) would grow without end.
  // Past the bound the whole dir goes and the next run is cold once (a cold
  // run of two files wrote ~9.5k entries, ~130 MB). A concurrent run in this
  // namespace whose write lands in the moved dir is not hurt: vitest serves a
  // module whose cache write failed inline.
  if (entries > MAX_CACHE_ENTRIES) await discard(dir);
  return dir;
}

/** ~550 MB at the measured ~14 KB per entry. */
const MAX_CACHE_ENTRIES = 40_000;

/** Move `dir` aside in one rename, then delete it: a reader never sees it half-gone. */
async function discard(dir: string): Promise<void> {
  const parked = join(
    vitestModuleCacheDir.ensureSync(),
    `${RETIRED_PREFIX}${randomUUID().slice(0, 8)}`,
  );
  try {
    renameSync(dir, parked);
  } catch (err) {
    // Another run moved it first.
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
    throw err;
  }
  await rm(parked, { recursive: true, force: true });
}

const RETIRED_PREFIX = ".retired-";

/**
 * Move the cache vitest wrote under the checkout before the runner named its
 * own (`node_modules/.vitest-cache`, up to ~10k files / 140 MB per checkout)
 * out of the checkout in one rename, then delete it there — deleting it in
 * place would be one more flood of events on the stream it was moved off.
 */
export async function retireCheckoutVitestCache(root: string): Promise<void> {
  const legacy = join(root, "node_modules", ".vitest-cache");
  if (!existsSync(legacy)) return;
  try {
    await discard(legacy);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EXDEV") throw err;
    // The data root is on another volume, so no rename takes it out: deleted
    // in place, one last burst of events on the checkout's stream.
    await rm(legacy, { recursive: true, force: true });
  }
}

/**
 * Remove the cache of every namespace that is gone (its registry dir,
 * `worktreeDataDir`, removed by the reaper) and any retired cache a killed run
 * left half-deleted. A live namespace always has its registry dir while its
 * tests run: the runner writes its test status there first.
 */
export async function pruneVitestModuleCaches(): Promise<void> {
  const root = vitestModuleCacheDir.path;
  let names: string[];
  try {
    names = readdirSync(root);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return;
    throw err;
  }
  const gone: string[] = [];
  for (const name of names) {
    if (name.startsWith(RETIRED_PREFIX)) gone.push(name);
    else if (!isNamespace(name))
      // Not ours (a Finder .DS_Store, vitest's own clearCache leftover): left
      // alone, and said, rather than failing every jsdom run on the host.
      console.log(
        `[test] ${join(root, name)} is not a namespace's vitest cache; left in place.`,
      );
    else if (!existsSync(worktreeDataDir(asNamespace(name)))) gone.push(name);
  }
  await Promise.all(
    gone.map((name) => rm(join(root, name), { recursive: true, force: true })),
  );
}
