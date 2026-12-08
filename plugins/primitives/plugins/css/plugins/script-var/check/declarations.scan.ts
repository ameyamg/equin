import type { FileFold } from "@plugins/plugin-meta/plugins/plugin-records/core";
import { varDeclarations } from "./scan";

// The script-written vars a set of runtime sources declares, as a fold kept
// along the directory tree: a pass after an edit re-reads only the edited
// files.

function lineOf(src: string, index: number): number {
  return src.slice(0, index).split("\n").length;
}

export interface VarDeclarationsPart {
  /** `<name>` → the `<file>:<line>` of each declaration of it. */
  declared: Record<string, string[]>;
  /** Report lines: a declaration the check cannot read. */
  unreadable: string[];
  /** The `reach: "self"` names (a family's as `<prefix>*`), once per declaration. */
  self: string[];
}

export const varDeclarationsFold: FileFold<null, VarDeclarationsPart> = {
  url: import.meta.url,
  scan(src, rel) {
    const part: VarDeclarationsPart = {
      declared: {},
      unreadable: [],
      self: [],
    };
    for (const d of varDeclarations(src)) {
      const at = `${rel}:${lineOf(src, d.index)}`;
      if (d.ok) {
        (part.declared[d.name] ??= []).push(at);
        if (d.reach === "self") part.self.push(d.name);
      } else part.unreadable.push(`  ${at} — ${d.problem}`);
    }
    return part;
  },
  combine(parts) {
    const declared: Record<string, string[]> = {};
    for (const p of parts)
      for (const [name, ats] of Object.entries(p.declared))
        (declared[name] ??= []).push(...ats);
    return {
      declared,
      unreadable: parts.flatMap((p) => p.unreadable),
      self: parts.flatMap((p) => p.self),
    };
  },
};
