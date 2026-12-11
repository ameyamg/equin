import { z } from "zod";
import type { ServerReport } from "@plugins/framework/plugins/server-core/core";
import { ReportKind, type ReportRow } from "@plugins/reports/server";
import { hostMatches } from "./egress-scope";
import type { ServiceEntry } from "./service";

// What the egress audit decides about one outbound call, and the two reports
// it files. Pure, so the audit (machine/) and its tests share it. The audit
// is report-only (user decision 2026-12-10): its reports are the census of
// every host equin calls; it throws on an undeclared host only once that
// census is clean (phase 3).

/** A host no declared service calls: an integration nobody accounted for. */
export const EGRESS_UNDECLARED_REPORT_KIND = "egress-undeclared-host";
/** A paid service's host reached around its metered client. */
export const EGRESS_BYPASS_REPORT_KIND = "egress-bypass";

/** What one outbound call is, to the audit. */
export type EgressVerdict =
  | { kind: "internal" }
  | { kind: "through-client" }
  | { kind: "free"; service: string }
  | { kind: "bypass"; service: string }
  | { kind: "undeclared" };

/**
 * A host that is not a third party: this machine, a private address, an IP
 * literal (a dial safeFetch pinned to a user-given URL it already checked),
 * a `.localhost` / `.local` / `.internal` name, a single-label name.
 */
export function isInternalHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h === "") return true;
  if (/\.(localhost|local|internal)$/.test(h)) return true;
  // A single-label name (`agent-browser`) resolves only through this machine's
  // own resolver (hosts file, a container network): never the public DNS.
  if (!h.includes(".") && !h.includes(":")) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return true; // IPv4 literal
  if (h.includes(":")) return true; // IPv6 literal
  return false;
}

/**
 * Judge one call to `host`, made inside the client scope of `inScope` (the
 * service whose client sends it) or outside every client (`null`).
 */
export function judgeEgress(
  catalogue: readonly ServiceEntry[],
  host: string,
  inScope: string | null,
): EgressVerdict {
  if (isInternalHost(host)) return { kind: "internal" };
  if (inScope !== null) {
    const own = catalogue.find((s) => s.id === inScope);
    // The client itself refuses a host it does not declare — a runtime-hosts
    // client by asking its plugin before every call.
    if (
      own !== undefined &&
      (own.runtimeHosts !== undefined || hostMatches(own.hosts, host))
    )
      return { kind: "through-client" };
  }
  const owner = catalogue.find(
    (s) => s.transport === "http" && hostMatches(s.hosts, host),
  );
  if (owner === undefined) return { kind: "undeclared" };
  // A call around the client is a bypass when the service has something to
  // count: money it costs, or a limit equin counts itself (by its client, its
  // pacer or an owner's ledger). A free service whose limits nobody counts
  // loses nothing to it (its refusals are recorded only through its client:
  // a gap, not a bypass).
  const counts =
    !("free" in owner.cost) ||
    Object.values(owner.meters).some((m) => m.source === "counted");
  return counts
    ? { kind: "bypass", service: owner.id }
    : { kind: "free", service: owner.id };
}

/**
 * The module that made a call, from a stack taken inside the fetch wrapper:
 * the first frame outside this plugin's audit, as a repo path
 * (`plugins/…/x.ts`), or an npm package (`npm:octokit`) — the second half of
 * the reports' fingerprint, so each caller of a host is one row.
 */
export function callerOf(stack: string, auditFiles: readonly string[]): string {
  for (const line of stack.split("\n").slice(1)) {
    const m = /\(?((?:\/|[A-Za-z]:\\)[^():]+):\d+:\d+\)?\s*$/.exec(line);
    if (m === null) continue;
    const file = m[1]!;
    if (auditFiles.some((f) => file.endsWith(f))) continue;
    const npm = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(file);
    if (npm !== null) return `npm:${npm[1]}`;
    const start = file.indexOf("/plugins/");
    return start === -1 ? file : file.slice(start + 1);
  }
  return "unknown";
}

const EgressSchema = z.object({
  host: z.string(),
  caller: z.string(),
  /** The paid service whose host was reached around its client (bypass only). */
  service: z.string().nullable(),
});
type EgressData = z.infer<typeof EgressSchema>;

/** The report one judged call files, or `null` when it is fine. */
export function egressReport(
  verdict: EgressVerdict,
  host: string,
  caller: string,
): ServerReport | null {
  switch (verdict.kind) {
    case "internal":
    case "through-client":
    case "free":
      return null;
    case "undeclared":
      return {
        kind: EGRESS_UNDECLARED_REPORT_KIND,
        message: `${caller} calls ${host}, which no external service declares`,
        data: { host, caller, service: null } satisfies EgressData,
      };
    case "bypass":
      return {
        kind: EGRESS_BYPASS_REPORT_KIND,
        message: `${caller} calls ${host} (${verdict.service}) around its metered client`,
        data: {
          host,
          caller,
          service: verdict.service,
        } satisfies EgressData,
      };
    default:
      return verdict satisfies never;
  }
}

function renderUndeclared(row: ReportRow): {
  title: string;
  description: string;
} {
  const d = EgressSchema.parse(row.data);
  return {
    title: `[egress] ${d.caller} calls undeclared host ${d.host}`,
    description: [
      `\`${d.caller}\` made an HTTP call to **${d.host}**, which no external service in the catalogue declares (integrations/billing).`,
      "",
      'Declare it where its client lives: `defineExternalService({ id, provider, account, hosts: [host], consoleUrl, cost, limits })` and list `ExternalService(handle)` in the plugin\'s contributions — `cost: { meters }` if it costs money, `{ free: "<why it costs nothing>" }` if not; `limits: { meters }` for the quotas and rate limits it calls under, `{ none: "<why>" }` if nothing limits it — then send its calls through the handle\'s `fetch`.',
      "",
      "The audit only reports today; once the census is clean it refuses undeclared hosts.",
      "",
      `**Occurrences:** ${row.count}`,
      `**First seen:** ${row.firstSeenAt.toISOString()}`,
    ].join("\n"),
  };
}

function renderBypass(row: ReportRow): { title: string; description: string } {
  const d = EgressSchema.parse(row.data);
  return {
    title: `[egress] ${d.caller} reaches ${d.service ?? d.host} around its client`,
    description: [
      `\`${d.caller}\` called **${d.host}**, a host of the paid service \`${d.service}\`, without going through that service's client — so its meters never saw the call.`,
      "",
      `Send it through the service handle's \`fetch\` (pass the handle's \`fetch\` where the code takes a fetch function).`,
      "",
      `**Occurrences:** ${row.count}`,
      `**First seen:** ${row.firstSeenAt.toISOString()}`,
    ].join("\n"),
  };
}

export const egressUndeclaredKind = ReportKind({
  kind: EGRESS_UNDECLARED_REPORT_KIND,
  schema: EgressSchema,
  fingerprint: (d: EgressData) => `${d.host}|${d.caller}`,
  meta: {
    tag: "[egress]",
    notif: "A call to a host no service declares",
    variant: "warning",
    category: "error",
  },
  renderTask: renderUndeclared,
});

export const egressBypassKind = ReportKind({
  kind: EGRESS_BYPASS_REPORT_KIND,
  schema: EgressSchema,
  fingerprint: (d: EgressData) => `${d.host}|${d.caller}`,
  meta: {
    tag: "[egress]",
    notif: "A paid service called around its client",
    variant: "warning",
    category: "error",
  },
  renderTask: renderBypass,
});
