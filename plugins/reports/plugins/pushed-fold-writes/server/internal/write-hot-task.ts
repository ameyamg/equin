import type { ReportRow } from "@plugins/reports/server";
import { PushedFoldWriteHotPayloadSchema } from "../../core";

// A cold claim stays wrong until fixed, so re-alert at most every 6h.
export const PUSHED_FOLD_WRITE_HOT_NOTIF_COOLDOWN_MS = 6 * 60 * 60 * 1000;

export function renderWriteHotTask(row: ReportRow): {
  title: string;
  description: string;
} {
  // Validated at ingest, so a failure here is a corrupted row (loud).
  const d = PushedFoldWriteHotPayloadSchema.parse(row.data);
  const minutes = Math.round(d.windowMs / 60_000);
  return {
    title: `[write-hot] ${d.table} is written often but folded into pushed live sets`,
    description: [
      `The entity-extension side table \`${d.table}\` was written **more than ${d.budget} times in ${minutes} min**, and it is folded into these pushed live sets (an \`all\` set or a preloaded window — every write of a row they hold is sent to every client):`,
      "",
      ...d.collections.map((c) => `- \`${c}\``),
      "",
      "Its exposure does not declare `exposes.writeHot`, so network/live treats it as cold and folds it (`foldsExposure`).",
      "",
      "**Fix**, in order of preference:",
      "- the side row is written for something nobody needs live → write it less often;",
      "- it is genuinely written often → declare `writeHot: { reason }` on the exposure (`defineExtensionShape({ exposes })`) with the measured write rate: pushed sets then leave it off, windows still fold, sort and filter by it.",
      "",
      `**Occurrences:** ${row.count}`,
      `**Worktree:** ${row.worktree}`,
      `**First seen:** ${row.firstSeenAt.toISOString()}`,
      `**Last seen:** ${row.lastSeenAt.toISOString()}`,
    ].join("\n"),
  };
}
