import type { ReportRow } from "@plugins/reports/server";
import {
  LINGER_BOUND_MS,
  checkPassLingeredMessage,
  formatSeconds,
  type CheckPassLingeredPayload,
} from "../../core";

// The lingering-pass task body, apart from the `ReportKind` wiring for the
// same reason as `render.ts`: testable without the reports server barrel.

const CHECK_DOC =
  "plugins/framework/plugins/cli/plugins/check/CLAUDE.md, section " +
  '"A finished check process ends within a bound"';

export function renderCheckPassLingeredTask(
  row: ReportRow,
  d: CheckPassLingeredPayload,
): { title: string; description: string } {
  const lines: string[] = [];
  lines.push(
    `A \`./equin check\` pass in \`${d.worktree}\` (pid ${d.pid}) printed its ` +
      `passing verdict and then did not exit: ${formatSeconds(d.lingeredMs)} ` +
      "later something it started still held its event loop open. A healthy check " +
      `process exits within a second. Past ${formatSeconds(LINGER_BOUND_MS)} its exit ` +
      "bound recorded what was alive and ended it with its verdict, so the build or " +
      "push waiting on it went on. The handle is still a leak: find who starts it " +
      "and make its owner release it.",
  );
  lines.push("");
  lines.push("**What to do:**");
  lines.push(
    "1. Read the live handle-like objects below. They are JSC's live objects " +
      "after a full collection, so each type's count includes released ones " +
      "nothing has dropped yet. A count above what a healthy pass leaves names " +
      "the suspect: a healthy pass ends with four record-reader `Worker`s and " +
      "the format thread, all unref'd.",
  );
  lines.push(
    "2. A `Timeout`: the timer callbacks below name the function each live " +
      "timer would call. `rg` for it, and check that its owner clears it or " +
      "`unref()`s it on every path.",
  );
  lines.push(
    "3. Reproduce with the same command (`./equin check --scope tree,deploy` is " +
      "a build's pass). The bound's line on stderr names the same handles.",
  );
  lines.push(`4. How the bound works: ${CHECK_DOC}.`);
  lines.push("");
  lines.push("**Live handle-like objects:**");
  if (d.liveHandles.length === 0) lines.push("- none");
  for (const h of d.liveHandles) lines.push(`- \`${h.type}\` ×${h.count}`);
  lines.push("");
  if (d.heap.read) {
    lines.push("**Live timers' callbacks:**");
    if (d.heap.timerCallbacks.length === 0) lines.push("- none");
    for (const c of d.heap.timerCallbacks)
      lines.push(`- \`${c.name}\` ×${c.count}`);
  } else {
    lines.push(`**Live timers' callbacks:** not read — ${d.heap.reason}`);
  }
  lines.push("");
  lines.push(`**Transcript:** \`${d.transcript}\``);
  lines.push(`**Run:** \`${d.runId}\``);
  lines.push(`**Occurrences:** ${row.count}`);
  lines.push(`**First seen:** ${row.firstSeenAt.toISOString()}`);
  lines.push(`**Last seen:** ${row.lastSeenAt.toISOString()}`);
  return {
    title: `[check-lingered] ${checkPassLingeredMessage(d)}`,
    description: lines.join("\n"),
  };
}
