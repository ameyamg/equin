import type { DataViewRowEntry, DataViewSection } from "./types";

/**
 * Every entry key the sections list, nested ones included (attached rows,
 * fold members): what a row moving between sections is still listed under.
 * A row that moved to another section is not leaving the view, so a fold
 * holding what left (a row folding out, a section folding away) never draws
 * it a second time — two copies of one row would be two focus stops of one
 * key (report-1797369717-ocsq8d).
 */
export function listedEntryKeys(
  sections: readonly DataViewSection<unknown>[],
): Set<string> {
  const listed = new Set<string>();
  const list = (entries: readonly DataViewRowEntry<unknown>[]): void => {
    for (const entry of entries) {
      listed.add(entry.key);
      if (entry.children) list(entry.children);
    }
  };
  for (const section of sections) list(section.entries);
  return listed;
}
