import { ReportKind, type ReportRow } from "@plugins/reports/server";
import {
  GUARD_CRASHED_KIND,
  GuardCrashedPayloadSchema,
  guardCrashedFingerprint,
} from "../../core";
import { renderGuardCrashedTask } from "./render";

/**
 * The `guard-crashed` report kind — category `harness`, so it reaches the
 * Harness faults stream and whichever background supervisor it is routed to.
 * An error: the call it crashed on was blocked (or judged by main's guard).
 */
export const guardCrashedKind = ReportKind({
  kind: GUARD_CRASHED_KIND,
  schema: GuardCrashedPayloadSchema,
  fingerprint: guardCrashedFingerprint,
  meta: {
    tag: "[guard-crashed]",
    notif: "A tool-call guard crashed",
    variant: "error",
    category: "harness",
  },
  renderTask: (row: ReportRow) =>
    renderGuardCrashedTask(row, GuardCrashedPayloadSchema.parse(row.data)),
});
