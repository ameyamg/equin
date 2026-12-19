import { ReportKind } from "@plugins/reports/server";
import type { ReportRow } from "@plugins/reports/server";
import {
  RestartCostPayloadSchema,
  type RestartCostOpPayload,
  type RestartCostPayload,
  type RestartRecoveryPayload,
} from "../../core";
import { splitInWords } from "./rank";

const s = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

/** What each source's findings are, for the description. */
const SOURCE_WORDS: Record<RestartCostOpPayload["source"], string> = {
  "slow-op": "slow-op findings (an op whose own time passed its bar)",
  "op-rate":
    "op-rate boot-window bursts (an op called far more than usual in a boot window; the time is its calls' own time)",
  "boot-budget": "boot-budget findings (a boot hook past its budget)",
};

// The `restart-cost` report kind (D29, dec-1795755542-58umxc): one report per
// op held as evidence of restarts' recoveries, filed once a day for the
// previous UTC day's top ops (./daily-job.ts). Per op, not one report for the
// day, so each op's fix is judged on its own: an op fixed and held again
// regresses. The default re-alert floor (10 min) lets each day's ranking
// ring again.
export const restartCostKind = ReportKind({
  kind: "restart-cost",
  schema: RestartCostPayloadSchema,
  // The recovery report is one per day under one fingerprint: a fix for slow
  // restarts regresses when a later day's restart is slow again.
  fingerprint: (d: RestartCostPayload) =>
    d.measure === "recovery"
      ? "restart-cost:recovery"
      : `restart-cost:${d.source}:${d.op}`,
  meta: {
    tag: "[restart-cost]",
    notif: "Restart cost",
    variant: "warning",
    category: "slow-op",
  },
  renderTask: (row: ReportRow) => {
    const d = RestartCostPayloadSchema.parse(row.data);
    if (d.measure === "recovery")
      return {
        title: `[restart-cost] Tabs slow to be live again after ${d.slowRestarts} of ${d.measuredRestarts} restarts on ${d.day} (slowest ${s(d.maxMs)})`,
        description: renderRecovery(row, d),
      };
    return {
      title: `[restart-cost] ${d.op} — ${s(d.perRestartMs)} ${d.measure === "work" ? "" : "queued "}per restart, ${d.restarts} restarts on ${d.day}`,
      description: renderDescription(row, d),
    };
  },
});

function renderDescription(row: ReportRow, d: RestartCostOpPayload): string {
  const lines: string[] = [];
  if (d.measure === "work")
    lines.push(
      `On ${d.day} (UTC), \`${d.op}\` spent **${s(d.totalMs)}** of own time inside ` +
        `the restart replay of **${d.restarts}** of the day's ${d.dayRestarts} restarts ` +
        `whose tabs replayed: **${s(d.perRestartMs)} per restart it ran in**, ` +
        `${d.count} finding${d.count === 1 ? "" : "s"}, the largest ${s(d.maxMs)}. ` +
        `It ranks **#${d.rank}** of the ${d.dayOps} ops whose work was held that day ` +
        `(${s(d.dayTotalMs)} in all).`,
    );
  // `queued`: only on a report filed before the recovery report replaced
  // the gates' ranking (rendered as it was filed).
  else
    lines.push(
      `On ${d.day} (UTC), readers queued on the gate \`${d.op}\` for **${s(d.totalMs)}** ` +
        `(their waits summed — in parallel, so it can exceed the wall clock) inside ` +
        `the restart replay of **${d.restarts}** of the day's ${d.dayRestarts} restarts ` +
        `whose tabs replayed: **${s(d.perRestartMs)} per restart it was congested in**, ` +
        `${d.count} finding${d.count === 1 ? "" : "s"}, the largest ${s(d.maxMs)}. ` +
        `It ranks **#${d.rank}** of the ${d.dayOps} queue gates held that day. ` +
        "This is congestion, not work: find what held the gate (its holders, on " +
        "the op's Debug → Slow Ops samples), not who waited.",
    );
  lines.push("");
  lines.push(
    "Each of these findings was seen while every tab was waiting to be live " +
      "again after a restart, so it filed no report of its own (it is " +
      "evidence of that restart's `live-again` reports, which file only past " +
      "their budget — D26 step 3). This daily total is where that work stays " +
      "visible: it is paid again on every restart. Find why the op is slow or " +
      "called at all during a restart, and fix the cause.",
  );
  lines.push("");
  lines.push(`**Op:** \`${d.op}\` — ${SOURCE_WORDS[d.source]}`);
  if (d.calls !== undefined) lines.push(`**Calls counted:** ${d.calls}`);
  if (d.split !== undefined)
    lines.push(
      `**Own time by part** (of the ${s(d.split.coveredMs)} whose split was measured — server spans): ` +
        splitInWords(d.split),
    );
  lines.push(`**Newest finding:** ${d.sample}`);
  if (d.others.length > 0) {
    lines.push("");
    lines.push(
      d.measure === "work"
        ? "**The rest of the day's ranking:**"
        : "**The day's other congested gates:**",
    );
    for (const o of d.others)
      lines.push(
        `- #${o.rank} \`${o.op}\` (${o.source}) — ${s(o.totalMs)} over ${o.restarts} restarts`,
      );
  }
  lines.push("");
  lines.push(
    "Each finding is also on Debug → Slow Ops (its op's row and samples) and " +
      "listed by any `live-again` report its restart filed.",
  );
  lines.push("");
  lines.push(`**Days filed:** ${row.count}`);
  lines.push(`**Worktree:** ${row.worktree}`);
  lines.push(`**First seen:** ${row.firstSeenAt.toISOString()}`);
  lines.push(`**Last seen:** ${row.lastSeenAt.toISOString()}`);
  return lines.join("\n");
}

const hhmm = (iso: string) => iso.slice(11, 19);

function renderRecovery(row: ReportRow, d: RestartRecoveryPayload): string {
  const lines: string[] = [];
  lines.push(
    `On ${d.day} (UTC), after **${d.slowRestarts}** of the ${d.measuredRestarts} restarts ` +
      `a visible tab recovered onto, the slowest tab waited **${s(d.slowBarMs)} or more** ` +
      "to be live again (its socket's drop → every read its reconnect replayed answered). " +
      `Per restart (its slowest tab): **${s(d.p50Ms)} median, ${s(d.p95Ms)} p95, ` +
      `${s(d.maxMs)} worst**. ${d.tabs} tab recover${d.tabs === 1 ? "y" : "ies"} counted ` +
      `(${s(d.totalTabMs)} waited in all${d.censoredTabs > 0 ? `; ${d.censoredTabs} only a lower bound` : ""}); ` +
      `${d.dayRestarts} restarts replayed that day.`,
  );
  lines.push("");
  lines.push(
    "This is what people waited, and what restarts are judged by. The queue " +
      "gates below are evidence of where that time went, not a cost of their " +
      "own: readers' waits summed grow with the herd's size times the drain, " +
      "so a loaded host multiplies them far past any tab's wait. A slow " +
      "restart on a loaded host (load below) is the host's; on a calm one, " +
      "look at what held its gates (Debug → Slow Ops) and its work.",
  );
  lines.push("");
  lines.push("**The slowest restarts:**");
  for (const r of d.slowest) {
    const gates = r.gates
      .map(
        (g) =>
          `\`${g.op}\` longest ${s(g.maxMs)} (${g.count} readers, ${s(g.totalMs)} summed)`,
      )
      .join(", ");
    const work = r.work.map((w) => `\`${w.op}\` ${s(w.totalMs)}`).join(", ");
    lines.push(
      `- ${hhmm(r.readyAt)} — tab waited **${s(r.tabMs)}**${r.censored ? " (at least)" : ""}` +
        ` (${r.tabs} tab${r.tabs === 1 ? "" : "s"}), host load ${r.load1 === null ? "unsampled" : r.load1.toFixed(0)}` +
        `, code ${r.commit === null ? "unknown" : r.commit.slice(0, 10)}` +
        (gates === "" ? "" : `; queued on ${gates}`) +
        (work === "" ? "" : `; held work ${work}`),
    );
  }
  if (d.gates.length > 0) {
    lines.push("");
    lines.push(
      "**The day's queue gates** (evidence, not ranked by their sums):",
    );
    for (const g of d.gates)
      lines.push(
        `- \`${g.op}\` — readers waited in ${g.restarts} restarts (${g.slowRestarts} of the slow ones), ` +
          `longest ${s(g.maxMs)}, ${s(g.totalMs)} summed`,
      );
  }
  lines.push("");
  lines.push(
    "Each tab's own recoveries are on the latency ledger (`reconnect`); a tab " +
      "still not live at 10 s filed its own `live-again` report.",
  );
  lines.push("");
  lines.push(`**Days filed:** ${row.count}`);
  lines.push(`**Worktree:** ${row.worktree}`);
  lines.push(`**First seen:** ${row.firstSeenAt.toISOString()}`);
  lines.push(`**Last seen:** ${row.lastSeenAt.toISOString()}`);
  return lines.join("\n");
}
