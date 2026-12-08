import { nullable, type FieldsRecord } from "@plugins/fields/core";
import { dateField } from "@plugins/fields/plugins/date/plugins/config/core";
import { intField } from "@plugins/fields/plugins/int/plugins/config/core";
import {
  enumTextField,
  textField,
} from "@plugins/fields/plugins/text/plugins/config/core";
import { entityRef } from "@plugins/infra/plugins/entities/core";
import type { MainWriteAsk } from "@plugins/infra/plugins/endpoints/core";
import {
  liveCollection,
  type LiveRowsCollection,
} from "@plugins/network/plugins/live/core";

/** A write the gate listed: one no browser sent, with no window token. */
export type MainWriteWatchEvent = Omit<
  MainWriteAsk,
  "caller" | "grantToken"
> & {
  readonly caller: "tool" | "unknown";
};

/** Who sent a watched write: never a browser (a browser's write is not watched). */
export const WATCHED_CALLERS = [
  "tool",
  "unknown",
] as const satisfies readonly MainWriteWatchEvent["caller"][];

/** The longest User-Agent a row keeps: a header is the caller's to make long. */
export const USER_AGENT_MAX = 200;

/**
 * One kind of write main would refuse once its write gate enforces (phase 1,
 * watch mode): an owner-only write no browser sent, on a route that declares
 * no `agentWrite`. One row per (method, route, caller, user agent), counted.
 */
export const mainWriteWatchFields = {
  /**
   * The row's key: the JSON of `[method, route, caller, userAgent]`
   * (`watchKey`), so a NULL user agent is a key of its own and the upsert has
   * one column to conflict on.
   */
  key: textField(),
  method: textField({ label: "Method" }),
  route: textField({ label: "Route", primary: true }),
  caller: enumTextField(WATCHED_CALLERS, {
    label: "Caller",
    options: {
      tool: { label: "Tool" },
      unknown: { label: "Unknown" },
    },
  }),
  /** The caller's User-Agent, cut to {@link USER_AGENT_MAX}; null when it sent none. */
  userAgent: nullable(textField({ label: "User agent" })),
  count: intField({ label: "Count", filterable: false }),
  firstSeenAt: dateField({ label: "First seen", filterable: false }),
  lastSeenAt: dateField({ label: "Last seen", filterable: false }),
  /** The request path of the latest one (the route with its params filled). */
  lastPath: textField({ label: "Last path" }),
} satisfies FieldsRecord;

/** The `main_write_watch` entity (table built in `server/internal/tables.ts`). */
export const mainWriteWatchEntityRef = entityRef(
  "main_write_watch",
  mainWriteWatchFields,
);

/**
 * The watch list, newest last seen first. Main-only data: only main's backend
 * records it, and the table is excluded from forks.
 */
export const mainWriteWatch = liveCollection(
  "privileged-access.main-write-watch",
  {
    // Its list's DataView surface: custom columns sort and filter in SQL.
    scopedColumns: true,
    from: mainWriteWatchEntityRef,
    pick: [
      "method",
      "route",
      "caller",
      "userAgent",
      "count",
      "lastSeenAt",
      "lastPath",
    ],
    carry: { pick: ["key", "firstSeenAt"] },
    id: "key",
    sortable: ["lastSeenAt", "count"],
    default: { orderBy: [["lastSeenAt", "desc"]], limit: 100 },
    maxLimit: 500,
  },
);

/** One row of the watch list. */
export type MainWriteWatchRow =
  typeof mainWriteWatch extends LiveRowsCollection<infer R> ? R : never;
