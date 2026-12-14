import type { CliAction } from "@plugins/framework/plugins/cli/core";
import { loadRepoFiles } from "@plugins/framework/plugins/tooling/core";
import { getWorktreeRoot } from "@plugins/infra/plugins/spawn/core";
import {
  describeKind,
  loadExemptions,
  type ResolvedExemption,
} from "@plugins/framework/plugins/tooling/plugins/exempt/core";

function groupBy<T>(
  items: readonly T[],
  key: (t: T) => string,
): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = out.get(k) ?? [];
    list.push(item);
    out.set(k, list);
  }
  return out;
}

const byText = (a: string, b: string): number => a.localeCompare(b);

/** `./equin exempt list`: a pure read of the manifests, no op, no grant. */
const run: CliAction<
  [],
  { rule?: string; plugin?: string; debt?: boolean; localParts?: boolean }
> = async (opts) => {
  const all = await loadExemptions(
    await loadRepoFiles(await getWorktreeRoot()),
  );
  const plugin = opts.plugin?.replace(/^plugins\//, "").replace(/\/$/, "");
  const selected = all.filter(
    (e) =>
      (opts.rule === undefined || e.rule === opts.rule) &&
      (plugin === undefined || e.plugin === plugin) &&
      (opts.debt !== true || e.kind === "debt") &&
      (opts.localParts !== true || e.kind === "local-part"),
  );
  if (selected.length === 0) {
    console.log("No exemptions match.");
    return;
  }

  const rules = groupBy(selected, (e) => e.rule);
  for (const rule of [...rules.keys()].sort(byText)) {
    const entries = rules.get(rule)!;
    const debt = entries.filter((e) => e.kind === "debt").length;
    console.log(
      `${rule} — ${entries.length} exemption${entries.length === 1 ? "" : "s"}` +
        (debt > 0 ? ` (${debt} debt)` : ""),
    );
    const plugins = groupBy(entries, (e) => e.plugin);
    for (const p of [...plugins.keys()].sort(byText)) {
      console.log(`  ${p}`);
      const sorted: ResolvedExemption[] = [...plugins.get(p)!].sort((a, b) =>
        a.path.localeCompare(b.path),
      );
      for (const e of sorted) {
        console.log(`    ${e.path} [${describeKind(e)}]`);
        console.log(`      ${e.reason}`);
        if (e.kind === "local-part") {
          for (const t of e.tried) {
            console.log(
              "fits" in t
                ? `      tried ${t.part}: fits — ${t.fits} moves it there`
                : `      tried ${t.part}: lacks ${t.lacks}`,
            );
          }
        }
      }
    }
    console.log("");
  }
  const count = (kind: ResolvedExemption["kind"]): number =>
    selected.filter((e) => e.kind === kind).length;
  // A local part a shared part fits is debt toward that part, whatever its kind.
  const fitting = selected.filter(
    (e) => e.kind === "local-part" && e.tried.some((t) => "fits" in t),
  ).length;
  console.log(
    `${selected.length} exemption${selected.length === 1 ? "" : "s"} across ${rules.size} rule${rules.size === 1 ? "" : "s"}` +
      ` (${count("debt")} debt, ${count("local-part")} local parts — ${fitting} of them a shared part fits —, ${count("sanctioned")} sanctioned)`,
  );
};

export default run;
