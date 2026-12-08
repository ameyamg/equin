import type { FileFold } from "@plugins/plugin-meta/plugins/plugin-records/core";
import { scriptVarsBlockOf, varDeclarations } from "./scan";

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
  /** app.css's SCRIPT-VARS block, when this part is app.css (null: absent). */
  stylesheet: { block: string | null }[];
}

export const varDeclarationsFold: FileFold<null, VarDeclarationsPart> = {
  url: import.meta.url,
  scan(src, rel) {
    const part: VarDeclarationsPart = {
      declared: {},
      self: [],
      unreadable: [],
      stylesheet: [],
    };
    if (rel.endsWith(".css")) {
      part.stylesheet.push({ block: scriptVarsBlockOf(src) });
      return part;
    }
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
      self: parts.flatMap((p) => p.self),
      unreadable: parts.flatMap((p) => p.unreadable),
      stylesheet: parts.flatMap((p) => p.stylesheet),
    };
  },
};
