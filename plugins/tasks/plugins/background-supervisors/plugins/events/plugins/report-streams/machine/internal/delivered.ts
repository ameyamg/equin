import type { EventLine } from "@plugins/tasks/plugins/background-supervisors/plugins/events/core";

/** One report a role's messages delivered, folded over every message that named it. */
export interface DeliveredReport {
  reportId: string;
  kind: string;
  /** Its title as the latest message carried it. */
  title: string;
  /** Occurrences summed over the messages. */
  count: number;
  /** A person waited on it in any message. */
  waited: boolean;
  /** The latest message that carried it. */
  messageId: string;
  sentAt: Date;
}

/** A delivered message, as the section reads it. */
export interface DeliveredMessage {
  id: string;
  sentAt: Date;
  lines: readonly EventLine[];
}

/** How many delivered reports the section lists before it says how many more. */
export const DELIVERED_SHOWN = 40;

/**
 * Every report named by `messages`' lines of `streams` (one per report,
 * folded), ranked as a message ranks them: a person waited on it first, then
 * the most recently delivered.
 */
export function collectDelivered(
  messages: readonly DeliveredMessage[],
  streams: ReadonlySet<string>,
  isReportId: (ref: string) => boolean,
): DeliveredReport[] {
  const byId = new Map<string, DeliveredReport>();
  for (const m of messages)
    for (const l of m.lines) {
      if (!streams.has(l.streamId) || l.ref === null || !isReportId(l.ref))
        continue;
      const seen = byId.get(l.ref);
      const latest = !seen || m.sentAt > seen.sentAt;
      byId.set(l.ref, {
        reportId: l.ref,
        kind: l.kind,
        title: latest ? l.title : seen.title,
        count: (seen?.count ?? 0) + l.count,
        waited: (seen?.waited ?? false) || l.waited,
        messageId: latest ? m.id : seen.messageId,
        sentAt: latest ? m.sentAt : seen.sentAt,
      });
    }
  return [...byId.values()].sort(
    (a, b) =>
      Number(b.waited) - Number(a.waited) ||
      b.sentAt.getTime() - a.sentAt.getTime(),
  );
}

export function deliveredMatches(r: DeliveredReport, query: string): boolean {
  return `${r.reportId} ${r.kind} ${r.title}`
    .toLowerCase()
    .includes(query.toLowerCase());
}

/**
 * The section's text: a heading naming how many reports the role was
 * delivered that no task has taken, then one line per report (ranked),
 * at most {@link DELIVERED_SHOWN}; null when there are none.
 */
export function formatDelivered(
  reports: readonly DeliveredReport[],
  query: string | null,
): string | null {
  if (reports.length === 0) return null;
  const shown = reports.slice(0, DELIVERED_SHOWN);
  const rest = reports.length - shown.length;
  const matching = query === null ? "" : ` matching "${query}"`;
  const head =
    `Reports delivered to you that no task has taken (${reports.length}${matching}` +
    (rest > 0
      ? `; the first ${shown.length} — pass \`query\` to find any other`
      : "") +
    "):";
  return [
    head,
    ...shown.map(
      (r) =>
        `- ${r.reportId} ×${r.count} ${r.kind} · ${r.title}` +
        (r.waited ? " · a person waited" : "") +
        ` · delivered ${r.sentAt.toISOString().slice(0, 16).replace("T", " ")} UTC (${r.messageId})`,
    ),
  ].join("\n");
}
