/**
 * A restart's tab recovery reaches the ledger raw: with a tab open, this
 * checkout's backend is hot-restarted through the gateway, and the tab's next
 * latency-ledger batch carries its recovery (the worktree socket's drop and
 * end instants, its awake time) — what the restart-cost recovery report
 * attributes to the restart. The tab is automated, so the report itself
 * would not count it; this checks the record, not the ranking.
 *
 *   ./equin run plugins/debug/plugins/restart-cost/e2e/tab-recovery-recorded.ts
 */

import {
  agentFetch,
  boot,
  pathUrl,
  report,
  targetNamespace,
  withBrowser,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/e2e";
import { waitFor } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/plugins/page-ready/core";
import type { E2eScript } from "@plugins/framework/plugins/tooling/plugins/e2e-harness/core";

export const e2e = {
  kind: "test",
  target: "build",
  writes: true,
  run: {
    manual: ["stateful"],
    why: "Hot-restarts this checkout's backend through the gateway.",
  },
} satisfies E2eScript;

const r = report(
  "restart-cost · a tab's recovery after a restart is recorded raw",
);
const ns = targetNamespace();

interface Posted {
  socket: string;
  droppedAt: number;
  endedAt: number;
  awakeMs: number;
  excluded: boolean;
}

await withBrowser(async ({ session }) => {
  const { page } = await session({ viewport: { width: 1200, height: 900 } });
  const posted: Posted[] = [];
  page.on("request", (req) => {
    if (!req.url().includes("/api/latency-ledger/client")) return;
    const body = req.postData();
    if (body === null) return;
    const parsed = JSON.parse(body) as { recoveries?: Posted[] };
    posted.push(...(parsed.recoveries ?? []));
  });
  await boot(page, pathUrl("/home"));
  const restartAt = Date.now();
  const res = await agentFetch(`/gateway/worktrees/${ns}/restart`, {
    method: "POST",
  });
  r.ok("the backend hot-restarts", res.ok, `HTTP ${res.status}`);
  const got = await waitFor(
    async () => posted.find((p) => p.socket === "worktree"),
    (p) => p !== undefined,
    { timeoutMs: 60_000 },
  );
  r.ok("the tab posts its worktree socket's recovery", got.ok);
  const rec = posted.find((p) => p.socket === "worktree");
  if (rec !== undefined) {
    console.log(
      `recovery: dropped ${rec.droppedAt - restartAt} ms after the restart was asked, ` +
        `awake ${Math.round(rec.awakeMs)} ms, excluded ${rec.excluded}`,
    );
    r.ok(
      "its drop is the restart's, its end after it",
      rec.droppedAt >= restartAt - 1_000 && rec.endedAt >= rec.droppedAt,
    );
  }
});

await r.finish();
