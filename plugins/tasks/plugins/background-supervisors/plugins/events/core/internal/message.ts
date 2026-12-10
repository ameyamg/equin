import { MESSAGE_LINES_SHOWN, type EventLine } from "./entities";

/**
 * How long the first event after a quiet period waits for the rest of its
 * burst: a crash filing several reports at once goes out as one message, not
 * as its first report followed by the rest a whole gap later.
 */
export const GATHER_WINDOW_MS = 5_000;

/**
 * When a role's gathered events go out: the later of the end of the quiet
 * period its last message started (`lastMessageAt` + `gapMs`; any outcome)
 * and the end of the gathering window its first waiting event opened
 * (`firstPendingAt` + {@link GATHER_WINDOW_MS}) — never before `now`.
 *
 * Derived from stored instants only, so every event of a burst and the flush
 * that sends them compute the same time. `lastMessageAt` is null when the
 * role has no message yet, `firstPendingAt` when nothing is waiting.
 */
export function nextMessageAt({
  lastMessageAt,
  gapMs,
  firstPendingAt,
  now,
}: {
  lastMessageAt: Date | null;
  gapMs: number;
  firstPendingAt: Date | null;
  now: Date;
}): Date {
  const ends = [now.getTime()];
  if (lastMessageAt !== null) ends.push(lastMessageAt.getTime() + gapMs);
  if (firstPendingAt !== null)
    ends.push(firstPendingAt.getTime() + GATHER_WINDOW_MS);
  return new Date(Math.max(...ends));
}

/** One summarized line: `×3 crash · Uncaught TypeError … (rep-…)`, marked
 * when a person waited on it. */
export function renderEventLine(l: EventLine): string {
  return (
    `×${l.count} ${l.kind} · ${l.title}${l.ref === null ? "" : ` (${l.ref})`}` +
    (l.waited ? " · a person waited" : "")
  );
}

/**
 * A message's lines in the order it shows them: every line a person waited
 * on first (a click's slow request outranks a restart burst however often
 * the burst repeated), then by count, then by `lastAt` order as given (a
 * stable sort keeps the caller's tie-break).
 */
export function rankEventLines<L extends EventLine>(lines: readonly L[]): L[] {
  return [...lines].sort(
    (a, b) => Number(b.waited) - Number(a.waited) || b.count - a.count,
  );
}

/** How long a hidden line's title may run before it is cut. */
const HIDDEN_TITLE_MAX = 60;

function sumEvents(lines: readonly EventLine[]): number {
  return lines.reduce((n, l) => n + l.count, 0);
}

function shortTitle(title: string): string {
  return title.length <= HIDDEN_TITLE_MAX
    ? title
    : `${title.slice(0, HIDDEN_TITLE_MAX - 1)}…`;
}

/**
 * The lines standing for the lines a message does not show in full: one per
 * kind, naming every hidden event by its title (cut), most events first —
 * `+3 crash not shown (158 events): e20 ×80; e22 ×78; …`. Each hidden event
 * is named, so the overflow cannot be summed up as "more of the same"
 * without reading what it is.
 */
export function renderHiddenLines(hidden: readonly EventLine[]): string[] {
  const byKind = new Map<string, EventLine[]>();
  for (const l of hidden)
    byKind.set(l.kind, [...(byKind.get(l.kind) ?? []), l]);
  return [...byKind]
    .sort((a, b) => sumEvents(b[1]) - sumEvents(a[1]))
    .map(([kind, ls]) => {
      const events = sumEvents(ls);
      const names = ls.map((l) => `${shortTitle(l.title)} ×${l.count}`);
      return `+${ls.length} ${kind} not shown (${events} ${events === 1 ? "event" : "events"}): ${names.join("; ")}`;
    });
}

/**
 * A message's text: a header naming how much it folds, then one line per
 * event — every one a person waited on, then the most frequent — always a
 * summary, never a whole report (the ref says where to read one). Past
 * {@link MESSAGE_LINES_SHOWN} lines the rest are named by title, one line per
 * kind, and the message's id says where to read every line with its ref
 * (`read_event_message`).
 */
export function renderEventMessage(
  lines: readonly EventLine[],
  streamLabel: (id: string) => string,
  since: Date | null,
  messageId: string,
): string {
  const ranked = rankEventLines(lines);
  const events = sumEvents(ranked);
  const streams = [...new Set(ranked.map((l) => streamLabel(l.streamId)))];
  const head =
    `${streams.join(", ")} — ${events} ${events === 1 ? "event" : "events"}` +
    (ranked.length > 1 ? ` · ${ranked.length} distinct` : "") +
    (since === null ? "" : ` since ${since.toISOString().slice(11, 16)} UTC`);
  // Every waited-on line is shown, whatever the cap: it is the one a person
  // felt, and a one-off of it ranks below nothing.
  const waited = ranked.filter((l) => l.waited).length;
  const shownCount = Math.max(waited, MESSAGE_LINES_SHOWN);
  const shown = ranked.slice(0, shownCount);
  const hidden = ranked.slice(shownCount);
  const body = shown.map((l) => `- ${renderEventLine(l)}`);
  if (hidden.length === 0) return [head, ...body].join("\n");
  return [
    head,
    ...body,
    ...renderHiddenLines(hidden).map((l) => `- ${l}`),
    "",
    `Every line, with its ref: \`read_event_message\` ${messageId}`,
  ].join("\n");
}
