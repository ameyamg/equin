import { db as appDb, type Db } from "@plugins/database/server";
import {
  defineServerContribution,
  reportServer,
  type ServerReport,
} from "@plugins/framework/plugins/server-core/core";
import { CUSTOM_SERVICE, type MeterDecl } from "../../core";
import { chargeMeters, type CountedCharge } from "./count";
import { hostMatches, inServiceScope } from "./egress-scope";
import { crossingReports, refusalReport } from "./reports";

// ── The catalogue ────────────────────────────────────────────────────────────

/**
 * What a service costs: the meters it draws from, or — for a service that
 * costs nothing — why. Required, no default: every service answers it.
 */
export type Billing =
  | { readonly meters: Readonly<Record<string, MeterDecl>> }
  | { readonly free: string };

/** One external service as the catalogue lists it — plain data (a type, so it is `ListData`). */
export type ServiceEntry = {
  /** The service's id, the first half of each of its meters' ids. */
  readonly id: string;
  /** Who bills it (`resend`, `google`). */
  readonly provider: string;
  /** Which of the provider's billing accounts it draws from. */
  readonly account: string;
  /**
   * How equin reaches it: `http` through its metered client (`hosts` the
   * hosts that client may call), `subprocess` through a program equin runs
   * (the Claude CLI), or `none` — equin never calls it, it only bills (a
   * plan, a credit). Only `http` has a client and hosts.
   */
  readonly transport: ServiceTransport;
  /** Every host its client calls: a request to any other is refused. Empty unless `http`. */
  readonly hosts: readonly string[];
  /**
   * Hosts no build can name — the user's own, known only at run time (their
   * deployed sites' domains) — in words; present only on such a service,
   * whose `hosts` is then empty. Its client asks the declaring plugin, per
   * call, whether the host is one of them (`RuntimeHosts.allows`).
   */
  readonly runtimeHosts?: string;
  /** The provider's billing page for this account. */
  readonly consoleUrl: string;
  readonly billing: Billing;
};

/** How equin reaches a service. */
export type ServiceTransport = "http" | "subprocess" | "none";

/** Any service handle, as the catalogue takes it. */
export interface AnyExternalService {
  readonly entry: ServiceEntry;
}

/**
 * The external-service catalogue: every service equin calls, contributed by
 * the plugin owning its client (`ExternalService(resend)` in its server
 * barrel). A data list, so every host reads it whole without starting a
 * contributor — the meters collection and the metered client's own check.
 */
export const ExternalService = defineServerContribution<
  ServiceEntry,
  AnyExternalService
>("external-services", {
  data: true,
  project: (service) => service.entry,
  docLabel: (entry) => entry.id,
});

// ── The handles ──────────────────────────────────────────────────────────────

/** The ids of a meter set's counted meters — what a call may charge. */
export type CountedMeterId<M> = {
  [K in keyof M & string]: M[K] extends { source: "counted"; by: "client" }
    ? K
    : never;
}[keyof M & string];

/** Units one call draws from one counted meter. */
export interface Charge<Id extends string> {
  meter: Id;
  units: number;
}

/**
 * What a metered call answered: the provider's response, or a refusal before
 * anything was sent — a blocking quota spent until `resetsAt`.
 */
export type MeteredFetchResult =
  | { ok: true; response: Response }
  | {
      ok: false;
      refused: "quota";
      /** The spent meter's id (`<service>.<meter>`). */
      meter: string;
      resetsAt: string | null;
    };

/**
 * A paid service. When it has counted meters, its client counts every call
 * on the meters it charges; when its meters are all read some other way (a
 * live reader asks the provider for the balance, an adapter reads the
 * owner's ledger), its client takes no charge — the provider bills the call,
 * and the meter reads it back.
 */
export type MeteredService<M> = AnyExternalService & {
  readonly id: string;
  readonly entry: MeteredEntry<M>;
} & ([CountedMeterId<M>] extends [never]
    ? {
        /** Send `request` to one of the service's hosts. */
        fetch(request: Request): Promise<Response>;
      }
    : {
        /**
         * Send `request`, counting `charge` first (so counts err high, never
         * low). `charge` names at least one of the service's counted meters:
         * a paid call with no meter has no spelling. A blocking quota the
         * charge would pass refuses it, typed — nothing is sent and nothing
         * counted.
         */
        fetch(
          request: Request,
          opts: {
            charge: readonly [
              Charge<CountedMeterId<M>>,
              ...Charge<CountedMeterId<M>>[],
            ];
          },
        ): Promise<MeteredFetchResult>;
      });

/** A service that costs nothing: its client takes no charge. */
export interface FreeService extends AnyExternalService {
  readonly id: string;
  fetch(request: Request): Promise<Response>;
}

/**
 * The hosts of a service whose hosts are the user's own data, known only at
 * run time (their deployed sites' domains): what they are, in words (the
 * catalogue's `runtimeHosts`), and whether a host is one of them now —
 * asked before every call, so the client still refuses any other host.
 */
export interface RuntimeHosts {
  readonly runtime: string;
  readonly allows: (host: string) => Promise<boolean>;
}

interface ServiceSpec {
  id: string;
  provider: string;
  account: string;
  hosts: readonly string[] | RuntimeHosts;
  consoleUrl: string;
}

/** What a metered call runs on: the database, the network, the clock, the reports, the catalogue. */
export interface MeteringDeps {
  db: Db;
  fetch: (request: Request) => Promise<Response>;
  now: () => Date;
  report: (report: ServerReport) => void;
  /**
   * The catalogue's service ids. Read from the build's list entries, which
   * every boot installs; a process that installed none throws here (loud,
   * never a skipped check).
   */
  catalogue: () => readonly string[];
}

const defaultDeps = (): MeteringDeps => ({
  db: appDb,
  fetch: (request) => fetch(request),
  now: () => new Date(),
  report: reportServer,
  catalogue: () => ExternalService.getContributions().map((e) => e.id),
});

/**
 * Declare an external service and get its only client. `billing` is required:
 * `{ meters }` for a paid service (each call charges them), `{ free: why }`
 * for one that costs nothing. The owning plugin also lists
 * `ExternalService(handle)` in its server contributions — the catalogue.
 *
 * `deps` is for tests (a throwaway database, a fake network, a catalogue).
 */
export function defineExternalService<
  const M extends Readonly<Record<string, MeterDecl>>,
>(
  spec: ServiceSpec & { billing: { meters: M } },
  deps?: Partial<MeteringDeps>,
): MeteredService<M>;
export function defineExternalService(
  spec: ServiceSpec & { billing: { free: string } },
  deps?: Partial<MeteringDeps>,
): FreeService;
export function defineExternalService(
  spec: ServiceSpec & { billing: Billing },
  deps: Partial<MeteringDeps> = {},
): AnyExternalService & {
  readonly id: string;
  readonly fetch: (...args: never[]) => Promise<unknown>;
} {
  const entry = entryOf(spec);
  const allows = Array.isArray(spec.hosts)
    ? null
    : (spec.hosts as RuntimeHosts).allows;
  const run = (): MeteringDeps => ({ ...defaultDeps(), ...deps });
  const send = (request: Request, d: MeteringDeps): Promise<Response> =>
    inServiceScope(entry.id, () => d.fetch(request));
  if ("free" in entry.billing) {
    return {
      id: entry.id,
      entry,
      fetch: async (request: Request) => {
        const d = run();
        await assertCallable(entry, allows, request, d);
        return send(request, d);
      },
    };
  }
  const meters = entry.billing.meters;
  // Not free (checked above): the entry carries the meter set.
  const metered = entry as MeteredEntry<Record<string, MeterDecl>>;
  const counted = Object.values(meters).some(
    (m) => m.source === "counted" && m.by === "client",
  );
  if (!counted)
    return {
      id: entry.id,
      entry: metered,
      fetch: async (request: Request) => {
        const d = run();
        await assertCallable(entry, allows, request, d);
        return send(request, d);
      },
    };
  return {
    id: entry.id,
    entry: metered,
    fetch: async (
      request: Request,
      opts: { charge: readonly Charge<string>[] } | undefined,
    ): Promise<MeteredFetchResult> => {
      // The type offers a charge-less fetch only for a service with no
      // client-counted meter; a meter set typed wider than its literal
      // declarations can still land a call here without one.
      if (opts === undefined || opts.charge.length === 0)
        throw new Error(
          `[billing] ${entry.id} has client-counted meters: a call charges at least one of them`,
        );
      const { charge } = opts;
      const d = run();
      await assertCallable(entry, allows, request, d);
      const now = d.now();
      const charges: CountedCharge[] = charge.map((c) => {
        const decl = meters[c.meter];
        if (decl === undefined)
          throw new Error(
            `[billing] ${entry.id}: no meter "${c.meter}" — declared: ${Object.keys(meters).join(", ")}`,
          );
        // The charge's type admits counted meters only; a cast past it lands here.
        if (decl.source !== "counted" || decl.by !== "client")
          throw new Error(
            `[billing] ${entry.id}: meter "${c.meter}" is ${decl.source === "counted" ? "counted by an adapter" : decl.source}, not counted by this client — a call cannot charge it`,
          );
        return { meter: `${entry.id}.${c.meter}`, decl, units: c.units };
      });
      const outcome = await chargeMeters(d.db, charges, now);
      if (!outcome.ok) {
        d.report(refusalReport(entry, outcome.refused));
        return {
          ok: false,
          refused: "quota",
          meter: outcome.refused.meter,
          resetsAt: outcome.refused.resetsAt,
        };
      }
      for (const report of crossingReports(entry, outcome.counted))
        d.report(report);
      return { ok: true, response: await send(request, d) };
    },
  };
}

/** A declared host: `api.example.com`, or `*.example.com` (any subdomain). */
const HOST = /^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/** A service or meter id: it is spelled into `<service>.<meter>@<period>`, so no `.` or `@`. */
const ID = /^[a-z0-9-]+$/;

/**
 * Declare a service equin pays for but never calls over HTTP: one it runs as
 * a program (`transport: "subprocess"` — the Claude CLI, its spend read by an
 * adapter over its own ledger), or one it only bills (`"none"` — a plan, a
 * credit). It has no client, so it takes no hosts and no client-counted
 * meter: its meters are adapter or manual ones. The owning plugin lists
 * `ExternalService(handle)` like any other.
 */
export function declareExternalService<
  const M extends Readonly<Record<string, MeterDecl>>,
>(
  spec: Omit<ServiceSpec, "hosts"> & {
    transport: "subprocess" | "none";
    billing: { meters: M & NoClientMeters<M> };
  },
): DeclaredService<M> {
  for (const [key, m] of Object.entries(spec.billing.meters))
    if (m.source === "counted" && m.by === "client")
      throw new Error(
        `[billing] ${spec.id}: meter "${key}" is counted by a client, and a ${spec.transport} service has none`,
      );
  return {
    id: spec.id,
    // entryOf copies `billing.meters` as given: the set is M.
    entry: entryOf({ ...spec, hosts: [] }, spec.transport) as MeteredEntry<M>,
  };
}

/** A meter set with no client-counted meter (a service with no client). */
type NoClientMeters<M> = {
  [K in keyof M]: M[K] extends { source: "counted"; by: "client" }
    ? never
    : M[K];
};

/** A service with no client: its meters are read by an adapter or typed by the user. */
export interface DeclaredService<M> extends AnyExternalService {
  readonly id: string;
  readonly entry: MeteredEntry<M>;
}

/** A paid service's entry, its meter set typed (what an adapter is typed against). */
export type MeteredEntry<M> = ServiceEntry & {
  readonly billing: { readonly meters: M };
};

function entryOf(
  spec: ServiceSpec & { billing: Billing },
  transport: ServiceTransport = "http",
): ServiceEntry {
  if (!ID.test(spec.id))
    throw new Error(
      `[billing] service id "${spec.id}" must be lowercase letters, digits and dashes`,
    );
  if (spec.id === CUSTOM_SERVICE)
    throw new Error(
      `[billing] service id "${CUSTOM_SERVICE}" is reserved for the items the user adds on the page`,
    );
  if (!("free" in spec.billing))
    for (const key of Object.keys(spec.billing.meters))
      if (!ID.test(key))
        throw new Error(
          `[billing] ${spec.id}: meter "${key}" must be lowercase letters, digits and dashes (it is part of "<service>.<meter>" and the count key)`,
        );
  const runtime = Array.isArray(spec.hosts)
    ? null
    : (spec.hosts as RuntimeHosts).runtime;
  const hosts: readonly string[] = Array.isArray(spec.hosts) ? spec.hosts : [];
  if (runtime !== null && runtime.trim() === "")
    throw new Error(
      `[billing] ${spec.id}: runtime hosts say, in words, which hosts they are`,
    );
  if (transport === "http" && hosts.length === 0 && runtime === null)
    throw new Error(`[billing] ${spec.id}: a service calls at least one host`);
  for (const host of hosts)
    if (!HOST.test(host))
      throw new Error(
        `[billing] ${spec.id}: host "${host}" must be a lowercase host name, or *.<domain> for its subdomains (no scheme, port or path)`,
      );
  if ("free" in spec.billing) {
    if (spec.billing.free.trim() === "")
      throw new Error(
        `[billing] ${spec.id}: a free service says why it costs nothing`,
      );
  } else if (Object.keys(spec.billing.meters).length === 0) {
    throw new Error(
      `[billing] ${spec.id}: a paid service draws from at least one meter (a service that costs nothing is { free: "<why>" })`,
    );
  }
  return {
    id: spec.id,
    provider: spec.provider,
    account: spec.account,
    transport,
    hosts: [...hosts],
    ...(runtime === null ? {} : { runtimeHosts: runtime }),
    consoleUrl: spec.consoleUrl,
    billing:
      "free" in spec.billing
        ? { free: spec.billing.free }
        : { meters: { ...spec.billing.meters } },
  };
}

/**
 * A call this client may make: to one of its declared hosts, from a service
 * the catalogue lists (a handle no plugin contributes would be paid for and
 * never shown).
 */
/**
 * A call its client refused, or could not judge, before sending anything (a
 * host it does not declare, a service the catalogue lacks, a runtime-hosts
 * check that threw): a bug of the caller's, never the provider's answer — so
 * a caller that reads a failed request as a verdict on the provider (a probe)
 * rethrows this one.
 */
export class CallNotSentError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "CallNotSentError";
  }
}

async function assertCallable(
  entry: ServiceEntry,
  allows: RuntimeHosts["allows"] | null,
  request: Request,
  deps: MeteringDeps,
): Promise<void> {
  const host = new URL(request.url).hostname;
  let allowed: boolean;
  try {
    allowed =
      allows === null ? hostMatches(entry.hosts, host) : await allows(host);
  } catch (err) {
    throw new CallNotSentError(
      `[billing] ${entry.id}: could not check whether it may call ${host}`,
      { cause: err },
    );
  }
  if (!allowed)
    throw new CallNotSentError(
      `[billing] ${entry.id} calls ${host}, which it does not declare (hosts: ${entry.runtimeHosts ?? entry.hosts.join(", ")})`,
    );
  if (!deps.catalogue().includes(entry.id))
    throw new CallNotSentError(
      `[billing] ${entry.id} is called but no plugin contributes it to the catalogue: list ExternalService(<its handle>) in the owning plugin's server contributions`,
    );
}
