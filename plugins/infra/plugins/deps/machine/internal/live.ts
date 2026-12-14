import { defineFileWatcher } from "@plugins/infra/plugins/file-watcher/server";
import { acquireCheckoutWatch } from "@plugins/infra/plugins/git/plugins/checkout-watch/server";
import { isRelease } from "@plugins/infra/plugins/paths/core";
import { REPO_ROOT } from "@plugins/infra/plugins/paths/plugins/repo-root/core";
import { serveValue } from "@plugins/network/plugins/live/machine";
import { runTracked } from "@plugins/infra/plugins/runtime-profiler/core";
import { relative, sep } from "node:path";
import { depsStates, type DepRow } from "../../core";
import { depsMovedBy, identityHoldable } from "./moved";
import { depsCacheDir } from "../../data-dirs";
import {
  declaredDeps,
  depStateAt,
  isDepKept,
  locateDep,
  type Dep,
  type DepLocation,
} from "../../deps";

/**
 * Each dependency's location (its identity), derived once and held while
 * `deps.states` is watched — until a change under one of its source's
 * `identityPaths`. Deriving costs spawns (a build's tool version and
 * `git ls-files`, uv's version: ~16 children for the declared set), while
 * what the cache watcher hears (an install, a `last-used` touch by any
 * `readyNow`) can never move an identity: on main that re-derived every
 * identity ~21 times an hour (Dec 12).
 *
 * Empty and unused while nobody watches: an unwatched load derives afresh.
 */
const held = new Map<string, DepLocation>();
/**
 * Bumped per dependency when its inputs move, and for all of them at once
 * (`epoch`) when the last watcher leaves, so a derive begun before either is
 * never kept — not even by a watch opened while it ran.
 */
const generation = new Map<string, number>();
let epoch = 0;
let watched = 0;

async function locationOf(dep: Dep): Promise<DepLocation> {
  if (watched === 0 || !identityHoldable(dep)) return await locateDep(dep);
  const known = held.get(dep.id);
  if (known !== undefined) return known;
  const before = { epoch, generation: generation.get(dep.id) ?? 0 };
  const at = await locateDep(dep);
  // A failure is never held: its cause (a tool `mise install` has not put
  // in place, an empty node_modules) mostly lies where no watch hears it
  // being fixed, and deriving it again is the way to see the fix.
  if (
    at.kind !== "failed" &&
    watched > 0 &&
    epoch === before.epoch &&
    (generation.get(dep.id) ?? 0) === before.generation
  ) {
    held.set(dep.id, at);
  }
  return at;
}

function forget(id: string): void {
  held.delete(id);
  generation.set(id, (generation.get(id) ?? 0) + 1);
}

async function loadDepRows(): Promise<DepRow[]> {
  return Promise.all(
    (await declaredDeps()).map(async (dep) => ({
      id: dep.id,
      owner: dep.owner,
      description: dep.description,
      sizeHint: dep.sizeHint,
      kind: dep.source.kind,
      source: dep.source.label,
      updates: dep.updates,
      kept: await isDepKept(dep),
      state: await depStateAt(dep, await locationOf(dep)),
    })),
  );
}

/** Open only while someone is subscribed to `deps.states` (see below). */
export const depsCacheWatcher = defineFileWatcher({
  name: "deps.cache",
  description:
    "While Debug → Dependencies is open, watches the dependency cache so an install or removal by any process shows up at once.",
  // The payloads: a `uv sync` writes thousands of files there, and only the
  // state files beside them matter.
  ignore: ["**/env/**"],
});

/**
 * Every declared dependency with its state, pushed.
 *
 * Two truths, moving at different times:
 * - **the identity** each dependency resolves to is a function of checkout
 *   files and toolchain (its source's `identityPaths`): derived once, held,
 *   and derived again only when a checkout watch hears one of those paths.
 * - **the state** at that identity is files under the deps cache, written by
 *   whichever process installs (a supervised child, a `./equin deps`
 *   command): every load re-reads it (a few small file reads per
 *   dependency), pushed by a watcher on that directory — not polling. The
 *   payloads (`env/`) are ignored: a `uv sync` writes thousands of files
 *   there, and only the state files beside them matter.
 *
 * External and bounded by the declared set, which the process holds.
 */
export const depsStatesServed = serveValue(depsStates, {
  source: "external",
  changes: "notified",
  loader: loadDepRows,
  whileSubscribed: async (_params, notify) => {
    const deps = await declaredDeps();
    // A release has no checkout to watch, and its identities derive nothing
    // (they are read from its sealed manifest): hold none there.
    const holding = !isRelease();
    const releaseCheckout = !holding
      ? (): void => {}
      : await acquireCheckoutWatch(REPO_ROOT, {
          refs: { also: [] },
          onChange: (changes) => {
            const paths = changes
              .filter((c) => c.area === "worktree")
              .map((c) => relative(REPO_ROOT, c.path).split(sep).join("/"));
            const moved = depsMovedBy(deps, paths);
            if (moved.length === 0) return;
            for (const dep of moved) forget(dep.id);
            notify();
          },
          // Events were lost: any input may have moved unheard.
          onResync: () => {
            for (const dep of deps) forget(dep.id);
            notify();
          },
    });
    // Held only from here: the checkout watch is live, so no input moves
    // unheard after an identity is derived.
    if (holding) watched += 1;
    const release = (): void => {
      releaseCheckout();
      if (!holding) return;
      watched -= 1;
      if (watched === 0) {
        held.clear();
        epoch += 1;
      }
    };
    let watcher: Awaited<ReturnType<typeof depsCacheWatcher.start>>;
    try {
      watcher = await depsCacheWatcher.start({
        dirs: [await depsCacheDir.ensure()],
        onChange: () => notify(),
      });
    } catch (err) {
      release();
      throw err;
    }
    // The stop is fire-and-forget (unsubscribing does not wait on parcel),
    // tracked so its cost lands on its own span.
    return () => {
      release();
      void runTracked("deps-cache:watcher-stop", () => watcher.stop());
    };
  },
});
