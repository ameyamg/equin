import { hostMatches } from "../../server/internal/egress-scope";

/** One catalogue entry as the build's list entries spell it — what the checks read of it. */
interface CatalogueEntry {
  id: string;
  hosts: string[];
  consoleUrl: string;
}

/**
 * Every entry of the external-service catalogue, read from the build's list
 * entries (`list-entries.generated.ts`: one `{ node, entry: <json> }` line per
 * entry). Throws when the list is missing or reads empty: a check that cannot
 * see the catalogue never passes.
 */
export function catalogueEntries(generated: string): CatalogueEntry[] {
  const start = generated.indexOf('"external-services": [');
  if (start === -1)
    throw new Error(
      'the build\'s list entries have no "external-services" list: run ./equin build',
    );
  const end = generated.indexOf("\n  ],", start);
  const entries: CatalogueEntry[] = [];
  for (const line of generated.slice(start, end).split("\n")) {
    const m = /entry: (\{.*\}) \},?\s*$/.exec(line);
    if (m === null) continue;
    entries.push(JSON.parse(m[1]!) as CatalogueEntry);
  }
  if (entries.length === 0)
    throw new Error("the external-service catalogue read empty: a parse bug");
  return entries;
}

/**
 * The hosts the catalogue accounts for: every `http` service's `hosts` (exact
 * or `*.domain`) and every service's `consoleUrl` host (a link, never a call).
 */
export function catalogueHosts(generated: string): string[] {
  return catalogueEntries(generated).flatMap((e) => [
    ...e.hosts,
    new URL(e.consoleUrl).hostname,
  ]);
}

/** Hosts that are never a third party: this machine, reserved example and test names. */
function isNeverThirdParty(host: string): boolean {
  return (
    host === "localhost" ||
    /\.(localhost|local|internal|test|example|invalid)$/.test(host) ||
    /(^|\.)example\.(com|org|net)$/.test(host) ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host)
  );
}

/** The hosts a line's `http(s)://` literals name that `known` does not account for. */
export function undeclaredHosts(
  line: string,
  known: readonly string[],
): string[] {
  const out: string[] = [];
  for (const m of line.matchAll(
    /https?:\/\/([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g,
  )) {
    const host = m[1]!.toLowerCase();
    if (isNeverThirdParty(host) || hostMatches(known, host)) continue;
    if (!out.includes(host)) out.push(host);
  }
  return out;
}
