import { mkdir, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";
import { exists } from "@plugins/packages/plugins/timed-fs/core";
import type { Dep, DepSource } from "./dep";
import { writeJsonAtomic } from "./ensure";
import { readJson } from "./state";
import { defaultStore, keptPath, type DepStore } from "./store";

const KeptFileSchema = z.object({ at: z.string() });

/**
 * Mark `dep` as kept: this machine wants it installed, whatever identity its
 * declaration moves to. A person's install writes it (the install endpoint:
 * an opt-in such as on-device dictation, or Debug → Dependencies' Install);
 * a feature's first use (`ensureDep`, `requestDep`) never does.
 *
 * The mark sits beside the identity dirs (`<id>/kept.json`), so it outlives
 * every one of them. The sweep walks directories only and leaves it; wiping
 * the whole cache forgets it with the payloads, so nothing re-downloads after
 * a disk reclaim on its own.
 */
export async function markDepKept(
  dep: Dep<DepSource>,
  opts: { store?: DepStore; now?: Date } = {},
): Promise<void> {
  const store = opts.store ?? (await defaultStore());
  const path = keptPath(store, dep.id);
  await mkdir(dirname(path), { recursive: true });
  await writeJsonAtomic(path, { at: (opts.now ?? new Date()).toISOString() });
}

/** Forget `dep`'s kept mark (a person removed it: they opted out). */
export async function unmarkDepKept(
  dep: Dep<DepSource>,
  opts: { store?: DepStore } = {},
): Promise<void> {
  const store = opts.store ?? (await defaultStore());
  await rm(keptPath(store, dep.id), { force: true });
}

/** Whether `dep` is kept (see {@link markDepKept}). */
export async function isDepKept(
  dep: Dep<DepSource>,
  opts: { store?: DepStore } = {},
): Promise<boolean> {
  const store = opts.store ?? (await defaultStore());
  const path = keptPath(store, dep.id);
  if (!(await exists(path))) return false;
  // Parsed, so a mark some other writer mangled fails loudly.
  await readJson(path, KeptFileSchema);
  return true;
}
