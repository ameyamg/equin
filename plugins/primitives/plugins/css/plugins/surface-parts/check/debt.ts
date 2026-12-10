import {
  covers,
  type ResolvedExemption,
} from "@plugins/framework/plugins/tooling/plugins/exempt/core";
import {
  asFsPath,
  type PluginId,
} from "@plugins/framework/plugins/plugin-id/core";
import { RAIL_COUNT_RULE, RAIL_RULE } from "./rules";

// The spacing rules' exemptions, compared between two sets of manifests. Pure.

/**
 * The exemptions of `rules` that the ratchet holds: `debt` and `sanctioned`.
 * A `local-part` of a spacing rule is not held — it names one file (the
 * manifest schema refuses a directory), which is the way through new code is
 * meant to take. For the rail rule every kind is held: an unheld local part
 * would be a free way to exempt a new file from it, and a local part is a
 * component with padding of its own, not one that writes a rail class.
 */
export function heldExemptions(
  exemptions: readonly ResolvedExemption[],
  rules: ReadonlySet<string>,
): ResolvedExemption[] {
  return exemptions.filter(
    (e) =>
      rules.has(e.rule) &&
      (e.rule === RAIL_RULE ||
        e.rule === RAIL_COUNT_RULE ||
        e.kind !== "local-part"),
  );
}

/**
 * The entries of `now` that exempt something `base` did not: an entry is
 * already there when, for the same rule, some base entry's target covers its
 * target. So an entry may be narrowed (`"."` replaced by the children still
 * unmigrated) or moved into a child plugin's manifest, never widened or added.
 */
export function addedExemptions(
  now: readonly ResolvedExemption[],
  base: readonly ResolvedExemption[],
): ResolvedExemption[] {
  return now.filter(
    (e) => !base.some((b) => b.rule === e.rule && covers(b.target, e.target)),
  );
}

/**
 * The base exemptions as they read after the plugin moves made since the base
 * (relocate's ledger entries the base lacks, in the order they were made): a
 * target under a moved plugin's old directory is rewritten to the new one. A
 * move carries its exemptions along — it adds or widens nothing — so the
 * ratchet compares like with like.
 */
export function followMoves(
  base: readonly ResolvedExemption[],
  moves: readonly { from: PluginId; to: PluginId }[],
): ResolvedExemption[] {
  return base.map((e) => {
    let target = e.target;
    for (const m of moves) {
      const from = `plugins/${asFsPath(m.from)}`;
      if (covers(from, target))
        target = `plugins/${asFsPath(m.to)}${target.slice(from.length)}`;
    }
    return target === e.target ? e : { ...e, target };
  });
}

/**
 * Where a path of today was before `moves` (the inverse of
 * {@link followMoves}, applied newest first): what to look up at the base.
 */
export function pathBeforeMoves(
  path: string,
  moves: readonly { from: PluginId; to: PluginId }[],
): string {
  let out = path;
  for (const m of [...moves].reverse()) {
    const to = `plugins/${asFsPath(m.to)}`;
    if (covers(to, out))
      out = `plugins/${asFsPath(m.from)}${out.slice(to.length)}`;
  }
  return out;
}
