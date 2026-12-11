import { AsyncLocalStorage } from "node:async_hooks";
import { reportServer } from "@plugins/framework/plugins/server-core/core";
import { installServiceScope } from "../../server/internal/egress-scope";
import {
  callerOf,
  egressReport,
  judgeEgress,
} from "../../server/internal/egress";
import { ExternalService } from "../../server/internal/service";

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

/**
 * The egress audit, report-only: wraps `globalThis.fetch` in this process
 * (the desktop backend: server and machine halves alike) so every outbound
 * call is judged against the external-service catalogue — a host no service
 * declares files `egress-undeclared-host`, a paid service's host reached
 * outside its client files `egress-bypass`, each once per host and caller in
 * this process (the reports' fingerprint keeps repeats on one row across
 * processes). It never refuses a call yet.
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
  const catalogue = ExternalService.getContributions();
  const seen = new Set<string>();
  const original = globalThis.fetch;
  const audited = (
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1],
  ): ReturnType<typeof fetch> => {
    const url = urlOf(input);
    // Bun's `unix` option dials a socket on this machine: the URL's host is
    // only a label (`http://agent-browser`), nothing leaves the machine.
    const viaSocket =
      typeof (init as { unix?: unknown } | undefined)?.unix === "string";
    if (
      !viaSocket &&
      url !== null &&
      (url.protocol === "https:" || url.protocol === "http:")
    ) {
      const verdict = judgeEgress(
        catalogue,
        url.hostname,
        clientScope.getStore() ?? null,
      );
      if (verdict.kind === "undeclared" || verdict.kind === "bypass") {
        const caller = callerOf(new Error().stack ?? "", AUDIT_FILES);
        const key = `${verdict.kind}|${url.hostname}|${caller}`;
        if (!seen.has(key)) {
          seen.add(key);
          const report = egressReport(verdict, url.hostname, caller);
          if (report !== null) reportServer(report);
        }
      }
    }
    return original(input, init);
  };
  globalThis.fetch = Object.assign(audited, original);
}
