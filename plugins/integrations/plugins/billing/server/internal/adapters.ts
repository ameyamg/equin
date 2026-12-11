import type { AnyPgTable, PgView } from "drizzle-orm/pg-core";
import { defineServerContribution } from "@plugins/framework/plugins/server-core/core";
import { AdaptedStateSchema, type AdaptedState } from "../../core";
import type { MeterDecl } from "../../core";
import type { MeteredEntry } from "./service";

/** What an adapter's read returns: each of its meters' state, by meter key. */
export type AdaptedStates<Id extends string> = Readonly<
  Record<Id, AdaptedState>
>;

/** The ids of a meter set's adapter meters — what its adapter reads. */
export type AdaptedMeterId<M> = {
  [K in keyof M & string]: M[K] extends { source: "counted"; by: "adapter" }
    ? K
    : never;
}[keyof M & string];

/**
 * The reader of one service's adapter meters, contributed by the plugin that
 * owns the ledger (`BillingAdapter(defineBillingAdapter(service, …))`): the
 * tables it reads (so `billing.meters` recomputes on every write to them),
 * an optional `watch` for a change no table carries (a config the limits
 * come from), and `read` — every adapter meter's state, in one call.
 */
export interface BillingAdapterEntry {
  readonly service: string;
  readonly meters: readonly string[];
  readonly reads: {
    /** Tables or views (a view is reached through its base tables). */
    readonly tables: readonly (AnyPgTable | PgView)[];
    readonly reason: string;
  };
  readonly watch?: (notify: () => void) => () => void;
  readonly read: () => Promise<Readonly<Record<string, AdaptedState>>>;
}

/** The adapters: behaviour, so a list of its own beside the data catalogue. */
export const BillingAdapter = defineServerContribution<BillingAdapterEntry>(
  "billing-adapters",
  { docLabel: (a) => a.service },
);

/**
 * The adapter of `service`'s adapter meters. `read` answers EVERY one of them
 * (typed against the service's own adapter meter ids), each checked against
 * its meter's kind on every read — a ledger answering a spend for a quota is
 * a loud error, never a reading.
 */
export function defineBillingAdapter<
  M extends Readonly<Record<string, MeterDecl>>,
>(
  service: { readonly entry: MeteredEntry<M> },
  spec: {
    reads: BillingAdapterEntry["reads"];
    watch?: BillingAdapterEntry["watch"];
    read: () => Promise<AdaptedStates<AdaptedMeterId<M>>>;
  },
): BillingAdapterEntry {
  const { id, billing } = service.entry;
  const kinds = new Map(
    Object.entries(billing.meters).flatMap(([key, m]) =>
      m.source === "counted" && m.by === "adapter" ? [[key, m.kind]] : [],
    ),
  );
  if (kinds.size === 0)
    throw new Error(`[billing] ${id} declares no adapter meter to read`);
  return {
    service: id,
    meters: [...kinds.keys()],
    reads: spec.reads,
    ...(spec.watch === undefined ? {} : { watch: spec.watch }),
    read: async () => {
      const states: Record<string, AdaptedState> = await spec.read();
      for (const [key, kind] of kinds) {
        const state = states[key];
        if (state === undefined)
          throw new Error(
            `[billing] ${id}: the adapter read no state for "${key}"`,
          );
        AdaptedStateSchema.parse(state);
        if (state.kind !== kind)
          throw new Error(
            `[billing] ${id}.${key} is a ${kind} meter; its adapter read a ${state.kind}`,
          );
      }
      return states;
    },
  };
}
