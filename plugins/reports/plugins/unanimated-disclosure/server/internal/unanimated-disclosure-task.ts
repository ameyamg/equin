import type { ReportRow } from "@plugins/reports/server";
import { UnanimatedDisclosurePayloadSchema } from "../../core";

// Notification re-arm window: the gated content is on a path the user takes
// again, so the bell resurfaces it every 6h rather than collapsing forever
// onto the first sighting. Same policy as popover-anchor-lost.
export const UNANIMATED_DISCLOSURE_NOTIF_COOLDOWN_MS = 6 * 60 * 60 * 1000;

export function renderUnanimatedDisclosureTask(row: ReportRow): {
  title: string;
  description: string;
} {
  // Validated by the schema at ingest, so this is a total parse; a failure is
  // a corrupted row and should surface loudly.
  const data = UnanimatedDisclosurePayloadSchema.parse(row.data);
  const noisePrefix = row.noise ? "[noise] " : "";
  const who = data.trigger?.element ?? "a collapsible trigger";
  const rawTitle = `${noisePrefix}[unanimated-disclosure] ${who} opened with no fold motion`;
  const title =
    rawTitle.length > 120 ? `${rawTitle.slice(0, 117)}...` : rawTitle;
  const t = data.trigger;
  const lines = [
    `**A collapsible opened onto content that did not fold with motion.** ${data.message} The collapsible's fold check (\`primitives/collapsible\`, \`fold-check.ts\`) saw its \`open\` flip to true with no mounted \`FoldMotion\` holding its fold token there to unfold it.`,
    "",
    `**Fault**`,
    `- **Cause:** \`${data.cause}\` — ${data.cause === "no-fold" ? "no `<FoldMotion {...contentProps}>` was rendered for the region (the bag never spread on one, or that one sits behind a loading branch or a condition)" : "the `FoldMotion` mounted already open in the flip's own commit: it (or a parent of it) is rendered only while open"}`,
    ...(t === null
      ? [
          "- **Trigger:** no element on the page names the region in its `aria-controls` (the trigger bag was not spread on a host)",
        ]
      : [
          `- **Trigger:** ${t.element}`,
          ...(t.path ? [`  - lineage: \`${t.path}\``] : []),
          ...(t.source ? [`  - source: \`${t.source}\``] : []),
          ...(t.owner ? [`  - owner: \`${t.owner}\``] : []),
          ...(t.selector ? [`  - selector: \`${t.selector}\``] : []),
        ]),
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
    `Render the \`<FoldMotion {...contentProps}>\` whenever its trigger is drawn, and put whatever gates the content (loading, an empty state, \`open\` itself) INSIDE it — never around it. A trigger drawn while its content is still loading folds open onto the loading state. See "The fold check" in \`plugins/primitives/plugins/collapsible/CLAUDE.md\`.`,
  ];
  return { title, description: lines.join("\n") };
}
