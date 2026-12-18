import type { ReportRow } from "@plugins/reports/server";
import { guardCrashedMessage, type GuardCrashedPayload } from "../../core";

// The task body, apart from the `ReportKind` wiring: testable without the
// reports server barrel.

const GUARDS_DOC =
  "plugins/framework/plugins/tooling/plugins/guards/CLAUDE.md, section " +
  '"A guard that crashes is reported"';

export function renderGuardCrashedTask(
  row: ReportRow,
  d: GuardCrashedPayload,
): { title: string; description: string } {
  const lines: string[] = [];
  lines.push(
    `The PreToolUse guard \`${d.guard}\` threw while judging a \`${d.tool}\` call in ` +
      `\`${d.checkout}\`, instead of answering. A crashing guard is a bug in the guard, ` +
      "not in the agent's command: the call was judged by main's guard instead, or " +
      "blocked when that crashed too (or this was main's guard).",
  );
  lines.push("");
  lines.push("**What to do:**");
  lines.push(
    "1. Reproduce: the call's input is below. Feed it to the guard's own test " +
      "(`runHook` in `core/runner.test.ts`, or the guard's `*.test.ts`).",
  );
  lines.push(
    "2. Fix the cause in the guard, on the ladder in CLAUDE.md: a guard must " +
      "answer for every input it can be handed (a path it cannot stat, an " +
      "unparseable command), never throw.",
  );
  lines.push(`3. How crashes are reported: ${GUARDS_DOC}.`);
  lines.push("");
  lines.push(
    `**Error:** \`${d.errorName}\`${d.errorCode ? ` (\`${d.errorCode}\`)` : ""}: ${d.errorMessage}`,
  );
  lines.push(
    `**Crashing frame:** ${d.topFrame ? `\`${d.topFrame}\`` : "none in this repo"}`,
  );
  lines.push("");
  lines.push("**Stack:**");
  lines.push("```");
  lines.push(d.stack);
  lines.push("```");
  lines.push("");
  lines.push("**Tool input:**");
  lines.push("```json");
  lines.push(d.toolInput);
  lines.push("```");
  lines.push("");
  lines.push(`**Working directory:** \`${d.cwd}\``);
  if (d.transcript) lines.push(`**Transcript:** \`${d.transcript}\``);
  lines.push(`**Occurrences:** ${row.count}`);
  lines.push(`**First seen:** ${row.firstSeenAt.toISOString()}`);
  lines.push(`**Last seen:** ${row.lastSeenAt.toISOString()}`);
  return {
    title: `[guard-crashed] ${guardCrashedMessage(d)}`,
    description: lines.join("\n"),
  };
}
