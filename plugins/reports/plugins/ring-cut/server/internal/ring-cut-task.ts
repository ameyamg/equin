import type { ReportRow } from "@plugins/reports/server";
import { ringPrimitivesText } from "@plugins/primitives/plugins/css/plugins/ui-kit/core";
import { RingCutPayloadSchema, type RingCutPayload } from "../../core";

// Notification re-arm window: the ring is on a screen the user comes back
// to, so the bell resurfaces it every 6h. Same policy as unanimated-disclosure.
export const RING_CUT_NOTIF_COOLDOWN_MS = 6 * 60 * 60 * 1000;

function describe(label: string, e: RingCutPayload["element"]): string[] {
  return [
    `- **${label}:** ${e.element}`,
    ...(e.path ? [`  - lineage: \`${e.path}\``] : []),
    ...(e.source ? [`  - source: \`${e.source}\``] : []),
    ...(e.owner ? [`  - owner: \`${e.owner}\``] : []),
    ...(e.selector ? [`  - selector: \`${e.selector}\``] : []),
  ];
}

export function renderRingCutTask(row: ReportRow): {
  title: string;
  description: string;
} {
  // Validated by the schema at ingest: a failure here is a corrupted row.
  const data = RingCutPayloadSchema.parse(row.data);
  const noisePrefix = row.noise ? "[noise] " : "";
  const rawTitle = `${noisePrefix}[ring-cut] ${data.element.element}'s ring is ${data.cause === "clipped" ? "cut" : "covered"}`;
  const title =
    rawTitle.length > 120 ? `${rawTitle.slice(0, 117)}...` : rawTitle;
  const lines = [
    `**A ring was painted and the reader did not see it whole.** ${data.message} The page's ring watch (\`reports/ring-cut\`) read it from the element's computed style and layout, after the change that drew it, and again a moment later.`,
    "",
    `**Fault**`,
    `- **Cause:** \`${data.cause}\` — ${data.cause === "clipped" ? "a clipping ancestor (a scroller, an `overflow: hidden` box, paint containment) or the window's edge cuts the ring on a side where the element itself is whole" : "an opaque box in the same scroller (a sticky header, a later sibling, a positioned layer) paints over the ring's band"}`,
    `- **Ring (as computed):** \`${data.ring}\``,
    `- **Sides lost:** ${data.sides.join(", ")}`,
    ...describe("Element", data.element),
    ...(data.by === null
      ? ["- **By:** the window's edge"]
      : describe("By", data.by)),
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
    `Find where the element's ring is written — the computed value above is what the browser resolved, so the source may spell it through a \`var()\`, a custom property, an arbitrary property or a script. ${ringPrimitivesText()} See "Rings are drawn inside the box" in \`plugins/primitives/plugins/css/plugins/ui-kit/CLAUDE.md\`.`,
  ];
  return { title, description: lines.join("\n") };
}
