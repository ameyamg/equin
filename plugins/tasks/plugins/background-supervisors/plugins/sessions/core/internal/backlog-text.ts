/**
 * The text of the `backlog` tool's answer — written by the tool and read back
 * by the transcript viewer, from this one place so the two cannot drift. A
 * reader keeps a line it cannot read as text: transcripts written before a
 * change still show.
 */

/** One backlog task, as its line says it. */
export interface BacklogLine {
  taskId: string;
  /** `main` | `sidequest` (kept as written: a track added later still reads). */
  track: string;
  /** The task's status when it is not `new` (`held`, `blocked`); null for a
   *  task simply waiting. */
  status: string | null;
  title: string;
  /** The task whose agent filed it; null when a person filed or routed it. */
  filedFrom: string | null;
}

const EMPTY = "The backlog is empty.";

export function formatBacklogLine(line: BacklogLine): string {
  const held = line.status === null ? "" : ` [${line.status}]`;
  const from = line.filedFrom === null ? "" : ` (filed from ${line.filedFrom})`;
  return `- ${line.taskId} [${line.track}]${held} ${line.title}${from}`;
}

/** How the tasks were read: the read's cap, whether it was reached (older
 *  tasks unread), and the query that narrowed the lines, if any. */
export interface BacklogRead {
  limit: number;
  cut: boolean;
  query: string | null;
}

/** The task list's answer: the header (with the query, and the cut when the
 *  read reached its limit), then one line per task — or the empty sentence.
 *  Sections the tool appends after it are separated by a blank line. */
export function formatBacklog(
  lines: readonly BacklogLine[],
  read: BacklogRead,
): string {
  if (lines.length === 0)
    return read.query === null
      ? EMPTY
      : `No backlog task matches "${read.query}".`;
  const matching = read.query === null ? "" : ` matching "${read.query}"`;
  const more = read.cut
    ? ` — of the oldest ${read.limit}; adopt, route or drop some to see the rest`
    : "";
  return `Backlog (${lines.length}${matching}${more}):\n${lines.map(formatBacklogLine).join("\n")}`;
}

export type ReadBacklogLine =
  ({ kind: "task" } & BacklogLine) | { kind: "text"; text: string };

export interface ReadBacklog {
  /** The task count its header states; 0 for the empty sentence, null when
   *  the text has neither (an error, a format this build does not know). */
  count: number | null;
  /** The header said the list was cut at the read limit. */
  truncated: boolean;
  lines: ReadBacklogLine[];
}

const HEADER = /^Backlog \((\d+)(?: matching "[^"]*")?( — [^)]*)?\):$/;
const NO_MATCH = /^No backlog task matches ".*"\.$/;
const LINE =
  /^- (\S+) \[([^\]\s]+)\](?: \[([^\]\s]+)\])? (.+?)(?: \(filed from (\S+)\))?$/;

export function readBacklog(text: string): ReadBacklog {
  // The task list is the first block; what follows a blank line (a section
  // the tool appended: delivered reports with no task) stays text.
  const [taskBlock = "", ...after] = text.split("\n\n");
  const tail = after
    .join("\n")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l): ReadBacklogLine => ({ kind: "text", text: l.trim() }));
  const first = taskBlock.trim();
  if (first === EMPTY || NO_MATCH.test(first))
    return { count: 0, truncated: false, lines: tail };
  const [head = "", ...rest] = taskBlock.split("\n");
  const header = HEADER.exec(head);
  const body = header ? rest : [head, ...rest];
  return {
    count: header ? Number(header[1]) : null,
    truncated: header?.[2] !== undefined,
    lines: [
      ...body.filter((l) => l.trim() !== "").map(readBacklogLine),
      ...tail,
    ],
  };
}

function readBacklogLine(line: string): ReadBacklogLine {
  const m = LINE.exec(line);
  if (!m) return { kind: "text", text: line.trim() };
  return {
    kind: "task",
    taskId: m[1]!,
    track: m[2]!,
    status: m[3] ?? null,
    title: m[4]!,
    filedFrom: m[5] ?? null,
  };
}
