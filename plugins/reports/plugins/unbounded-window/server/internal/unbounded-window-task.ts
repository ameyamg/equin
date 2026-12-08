import type { ReportRow } from "@plugins/reports/server";
import { UnboundedWindowPayloadSchema } from "../../core";

// Notification re-arm window: the layout reproduces on every mount of the
// list, so the bell resurfaces it every 6h rather than collapsing onto the
// first sighting. Same policy as panel-overflow and viewport-escape.
export const UNBOUNDED_WINDOW_NOTIF_COOLDOWN_MS = 6 * 60 * 60 * 1000;

export function renderUnboundedWindowTask(row: ReportRow): {
  title: string;
  description: string;
} {
  // Validated by the schema at ingest, so this is a total parse; a failure is
  // a corrupted row and should surface loudly.
  const data = UnboundedWindowPayloadSchema.parse(row.data);
  const noisePrefix = row.noise ? "[noise] " : "";
  const where = data.region ?? data.origin ?? data.scroller;
  const rawTitle = `${noisePrefix}[unbounded-window] ${where} — a windowed list drew all ${data.rows} rows`;
  const title =
    rawTitle.length > 120 ? `${rawTitle.slice(0, 117)}...` : rawTitle;

  const lines = [
    `**A windowed list drew every row.** virtual-rows windows by the height of its scroller (the nearest ancestor styled \`overflow: auto\`). That scroller grew with its content instead of bounding it, so the window's viewport was the whole list: ${data.rows} of ${data.items} rows drawn, where a bounded one draws about a screen of them. Each row is DOM to style, lay out and paint, so the cost grows with the list (Places' phone sheet: 449 rows, ~15k elements, a 0.6–0.9 s load task).`,
    "",
    `**The primitive's own words**`,
    `> ${data.message}`,
    "",
    `**Fault**`,
    `- **Pane:** ${data.region ?? "(no region above it)"}`,
    `- **List:** ${data.origin ?? "(no UI-context node above it)"}`,
    ...(data.originPath ? [`- **Lineage:** \`${data.originPath}\``] : []),
    `- **Scroller:** \`${data.scroller}\``,
    `- **Scroller height:** ${Math.round(data.viewportHeight)}px on a ${Math.round(data.screenHeight)}px screen`,
    `- **Rows drawn:** ${data.rows} of ${data.items} (${Math.round(data.extent)}px)`,
    "",
    `**Report**`,
    `- **Source:** ${row.source}`,
    `- **Worktree:** ${row.worktree}`,
    `- **Fingerprint:** ${row.fingerprint}`,
    `- **Count:** ${row.count}`,
    `- **First seen:** ${row.firstSeenAt.toISOString()}`,
    `- **Last seen:** ${row.lastSeenAt.toISOString()}`,
    ...(row.url ? [`- **URL:** ${row.url}`] : []),
    ...(row.userAgent ? [`- **User-Agent:** ${row.userAgent}`] : []),
    "",
    `**How to fix**`,
    `Open the URL at the reported screen size and walk up from the scroller: find the first box whose height comes from its content rather than from its parent. Usually a block box in a chain of \`flex-1 min-h-0\` fills (make it a flex column, or give it \`h-full\`), or an \`overflow-x-auto\` wrapper between the rows and the box that really scrolls them (it computes \`overflow-y: auto\` too, so the window takes it for the scroller). Fix the host's layout, never the list: the list is right to window by its scroller. Confirm by counting \`[data-virtual-key]\` elements before and after.`,
  ];
  return { title, description: lines.join("\n") };
}
