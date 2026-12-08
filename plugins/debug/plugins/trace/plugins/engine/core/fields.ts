import { z } from "zod";
import { fieldsToZodObject, type FieldsRecord } from "@plugins/fields/core";
import { uuidField } from "@plugins/fields/plugins/uuid/plugins/config/core";
import { textField } from "@plugins/fields/plugins/text/plugins/config/core";
import { dateField } from "@plugins/fields/plugins/date/plugins/config/core";
import { durationField } from "@plugins/fields/plugins/duration/plugins/config/core";
import { jsonField } from "@plugins/fields/plugins/json/plugins/config/core";
import { boolField } from "@plugins/fields/plugins/bool/plugins/config/core";
import { entityRef } from "@plugins/infra/plugins/entities/core";
import { TraceSnapshotSchema, type TraceSnapshot } from "./types";

// One durable trace row. The `traces` table AND the `Trace` wire schema both
// derive from this single record (via defineEntity in server/internal/tables.ts
// and fieldsToZodObject here), so a column/schema drift is unrepresentable —
// the boot-profile storage precedent.
//
// Every column but `snapshot` is metadata a list reads, written once at insert
// from the snapshot it duplicates (persist-trace.ts), so no list or scan ever
// reads the snapshot blob (~55 KB a row, TOASTed): projecting even one scalar
// out of it de-TOASTs and parses the whole value per row — 200 rows of the Slow
// Events list read ~34 MB that way (2.9 s on main, Dec 8). `wallTime`,
// `windowSpanMs` (atMs − windowStartMs) and `critical` are the snapshot's own
// values; only the single-trace detail reads `snapshot`. `createdAt` carries the index that serves both list ordering
// (newest first) and the 7-day sweep's range delete. The labels are the Slow
// Events list's columns: the `traceEvents` collection picks them.
export const traceFields = {
  id: uuidField(),
  worktree: textField(),
  triggerKind: textField({ label: "Trigger" }),
  triggerLabel: textField({ label: "Operation", primary: true }),
  durationMs: durationField({ label: "Duration" }),
  thresholdMs: durationField(),
  /** The snapshot's ISO wall-clock anchor: the END of the captured window. */
  wallTime: textField(),
  /** The captured window's width (`atMs − windowStartMs`), on the profiler clock. */
  windowSpanMs: durationField(),
  /** The trigger's `critical` flag (absent → false). */
  critical: boolField(),
  snapshot: jsonField<TraceSnapshot>({ schema: TraceSnapshotSchema }),
  createdAt: dateField({ label: "When" }),
} satisfies FieldsRecord;

/** The `traces` entity: the table is built from these fields (`server/internal/tables.ts`). */
export const tracesEntityRef = entityRef("traces", traceFields);

export const TraceSchema = fieldsToZodObject(traceFields);
export type Trace = z.infer<typeof TraceSchema>;
