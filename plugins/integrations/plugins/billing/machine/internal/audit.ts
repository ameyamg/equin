import { AsyncLocalStorage } from "node:async_hooks";
import {
  reportServer,
  type ServerReport,
} from "@plugins/framework/plugins/server-core/core";
import { installServiceScope } from "../../server/internal/egress-scope";
import {
  callerOf,
  egressReport,
  isIpLiteral,
  judgeEgress,
  logicalHost,
} from "../../server/internal/egress";
import { refusalOf, refusedReport } from "../../server/internal/refusals";
import {
  ExternalService,
  type ServiceEntry,
} from "../../server/internal/service";

/** The files of the audit itself: a caller is the first frame outside them. */
const AUDIT_FILES = ["billing/machine/internal/audit.ts"];

/** The service whose client is sending, through every await of its request. */
const clientScope = new AsyncLocalStorage<string>();

let installed = false;

/** The URL of a fetch's first argument, or `null` for one that is not absolute. */
function urlOf(input: unknown): URL | null {
  const href =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input instanceof Request
          ? input.url
          : null;
  if (href === null || !URL.canParse(href)) return null;
  return new URL(href);
}

/** What the audited fetch runs on: the catalogue, the client scope, the reports, the clock. */
export interface AuditDeps {
  catalogue: readonly ServiceEntry[];
  /** The service whose client is sending this call, or `null` outside every client. */
  inScope: () => string | null;
  report: (report: ServerReport) => void;
  now: () => Date;
}

/** The `Host` header a call carries, or `null`. */
function hostHeaderOf(
  input: unknown,
  init: RequestInit | undefined,
): string | null {
  if (init?.headers !== undefined) return new Headers(init.headers).get("host");
  return input instanceof Request ? input.headers.get("host") : null;
}

/** `url` addressed to `host` (a pinned dial named by its logical host), for the report's endpoint. */
function urlWithHost(url: URL, host: string): string {
  if (url.hostname === host) return url.href;
  const named = new URL(url.href);
  named.hostname = host;
  named.port = "";
  return named.href;
}

/** The method of a fetch's arguments, as the request will send it. */
function methodOf(input: unknown, init: RequestInit | undefined): string {
  return (
    init?.method ?? (input instanceof Request ? input.method : "GET")
  ).toUpperCase();
}

/**
 * `original` wrapped so every outbound call is judged against the catalogue
 * (egress reports, each once per verdict, host and caller in this wrapper)
 * and every call made around a client has its provider refusal recorded:
 * a 429, or a 403 naming a rate or quota limit, files `billing-refused` for
 * the host's service — or the host itself when no service declares it.
 * A call through a client is not read here: its client records its refusal,
 * so each refusal is filed once.
 */
export function createAuditedFetch(
  original: typeof fetch,
  deps: AuditDeps,
): (
  input: Parameters<typeof fetch>[0],
  init?: Parameters<typeof fetch>[1],
) => ReturnType<typeof fetch> {
  const seen = new Set<string>();
  return async (input, init) => {
    const url = urlOf(input);
    // Bun's `unix` option dials a socket on this machine: the URL's host is
    // only a label (`http://agent-browser`), nothing leaves the machine.
    const viaSocket =
      typeof (init as { unix?: unknown } | undefined)?.unix === "string";
    if (
      viaSocket ||
      url === null ||
      (url.protocol !== "https:" && url.protocol !== "http:")
    )
      return original(input, init);
    const host = logicalHost(
      deps.catalogue,
      url.hostname,
      // Only a pinned dial's Host header can name another host.
      isIpLiteral(url.hostname) ? hostHeaderOf(input, init) : null,
    );
    const verdict = judgeEgress(deps.catalogue, host, deps.inScope());
    if (verdict.kind === "internal" || verdict.kind === "through-client")
      return original(input, init);
    // The stack is only readable now, before the first await; it is read
    // into a caller only when a report needs one.
    const at = new Error();
    let caller: string | null = null;
    const callerNow = (): string =>
      (caller ??= callerOf(at.stack ?? "", AUDIT_FILES));
    if (verdict.kind === "undeclared" || verdict.kind === "bypass") {
      const key = `${verdict.kind}|${host}|${callerNow()}`;
      if (!seen.has(key)) {
        seen.add(key);
        const report = egressReport(verdict, host, callerNow());
        if (report !== null) deps.report(report);
      }
    }
    const response = await original(input, init);
    const refusal = await refusalOf(response);
    if (refusal !== null) {
      const service =
        verdict.kind === "undeclared"
          ? undefined
          : deps.catalogue.find((s) => s.id === verdict.service);
      deps.report(
        refusedReport(
          service === undefined ? { host } : { service },
          { method: methodOf(input, init), url: urlWithHost(url, host) },
          refusal,
          deps.now(),
          callerNow(),
        ),
      );
    }
    return response;
  };
}

/**
 * The egress audit, report-only: wraps `globalThis.fetch` in this process
 * (the desktop backend: server and machine halves alike) so every outbound
 * call is judged against the external-service catalogue — a host no service
 * declares files `egress-undeclared-host`, a paid service's host reached
 * outside its client files `egress-bypass`, each once per host and caller in
 * this process (the reports' fingerprint keeps repeats on one row across
 * processes) — and a provider refusal of any call made around a client files
 * `billing-refused`. It never refuses a call yet.
 *
 * Not covered: `node:http` / `node:https` used directly (an SDK with its own
 * transport) and subprocesses — the census names only what goes through
 * `fetch`.
 */
export function installEgressAudit(): void {
  if (installed) return;
  installed = true;
  installServiceScope({
    run: (service, fn) => clientScope.run(service, fn),
  });
  const original = globalThis.fetch;
  const audited = createAuditedFetch(original, {
    catalogue: ExternalService.getContributions(),
    inScope: () => clientScope.getStore() ?? null,
    report: reportServer,
    now: () => new Date(),
  });
  globalThis.fetch = Object.assign(audited, original);
}
