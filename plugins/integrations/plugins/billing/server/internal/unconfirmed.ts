import { z } from "zod";
import {
  reportServer,
  type ServerReport,
} from "@plugins/framework/plugins/server-core/core";
import { defineJob, type EnqueueTx } from "@plugins/infra/plugins/jobs/server";
import { ReportKind, type ReportRow } from "@plugins/reports/server";
import {
  meterState,
  unconfirmedAt,
  type ManualMeterDecl,
  type ManualValue,
  type MeterRow,
} from "../../core";
import { loadMeters } from "./served";

/** A manual value went past its renewal, expiry or confirm-by date with nothing new typed. */
export const BILLING_UNCONFIRMED_REPORT_KIND = "billing-unconfirmed";

const UnconfirmedSchema = z.object({
  meter: z.string(),
  label: z.string(),
  enteredAt: z.string(),
  since: z.string(),
  consoleUrl: z.string().nullable(),
});
type UnconfirmedData = z.infer<typeof UnconfirmedSchema>;

const JobInput = z.object({
  meter: z.string(),
  /** The entry the job was scheduled for: a newer one supersedes it. */
  enteredAt: z.string(),
});

/**
 * The report a lapsed value files, or `null` when the row's newest entry is
 * not the one the job was scheduled for (a newer value superseded it) or has
 * not lapsed at `now`. Pure, for the job and its tests.
 */
export function unconfirmedReport(
  row: MeterRow | undefined,
  enteredAt: string,
  now: Date,
): ServerReport | null {
  if (row === undefined || row.manual === null) return null; // deleted
  if (row.manual.enteredAt !== enteredAt) return null; // superseded
  const state = meterState(row, now);
  if (state.kind !== "reading" || state.unconfirmedSince === null) return null;
  const data: UnconfirmedData = {
    meter: row.id,
    label: row.label,
    enteredAt,
    since: state.unconfirmedSince,
    consoleUrl: row.consoleUrl,
  };
  return {
    kind: BILLING_UNCONFIRMED_REPORT_KIND,
    message: headline(data),
    data,
  };
}

/**
 * Runs at the instant a typed value lapses (scheduled when it is typed — no
 * sweep): files `billing-unconfirmed` unless a newer value was typed since.
 */
export const billingUnconfirmedJob = defineJob({
  name: "billing.unconfirmed",
  description:
    "Reports a plan or credit typed on the Subscriptions & quotas page once its renewal, expiry or confirm-by date passes with no new value typed, so a stale value is never shown as fine.",
  hold: "instant",
  input: JobInput,
  event: z.never(),
  dedup: { key: (input) => `${input.meter}@${input.enteredAt}` },
  run: async ({ input }) => {
    const row = (await loadMeters()).find((m) => m.id === input.meter);
    const report = unconfirmedReport(row, input.enteredAt, new Date());
    if (report !== null) reportServer(report);
  },
});

/**
 * Schedule the lapse report of a value just typed, in the transaction that
 * wrote it — at the instant it lapses, if anything in it does.
 */
export async function scheduleUnconfirmed(
  tx: EnqueueTx,
  meter: string,
  decl: ManualMeterDecl,
  value: ManualValue,
  enteredAt: Date,
): Promise<void> {
  if (value.kind === "not-held") return;
  const at = unconfirmedAt(decl, value, enteredAt);
  if (at === null) return;
  await billingUnconfirmedJob.enqueue(
    { meter, enteredAt: enteredAt.toISOString() },
    { tx, runAt: at },
  );
}

function headline(d: UnconfirmedData): string {
  return `${d.label} needs confirming: its value from ${d.enteredAt.slice(0, 10)} lapsed on ${d.since.slice(0, 10)}`;
}

function renderTask(row: ReportRow): { title: string; description: string } {
  const d = UnconfirmedSchema.parse(row.data);
  return {
    title: `[billing] ${headline(d)}`,
    description: [
      `The manual meter \`${d.meter}\` (${d.label}) still shows the value typed on ${d.enteredAt}, which lapsed on ${d.since} (a renewal or expiry passed, or it was due to be confirmed).`,
      "",
      `Check the provider's billing page${d.consoleUrl === null ? "" : ` (${d.consoleUrl})`} and type the current value on Debug → Subscriptions & quotas — or mark it as not held.`,
      "",
      `**Occurrences:** ${row.count}`,
      `**First seen:** ${row.firstSeenAt.toISOString()}`,
    ].join("\n"),
  };
}

/** `billing-unconfirmed`: a typed plan or credit lapsed with nothing new typed. */
export const billingUnconfirmedKind = ReportKind({
  kind: BILLING_UNCONFIRMED_REPORT_KIND,
  schema: UnconfirmedSchema,
  fingerprint: (d: UnconfirmedData) => `${d.meter}@${d.enteredAt}`,
  meta: {
    tag: "[billing]",
    notif: "A plan or credit you typed needs confirming",
    variant: "warning",
    category: "error",
  },
  renderTask,
});
