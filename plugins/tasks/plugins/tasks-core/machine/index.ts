import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";
import {
  KeepInFork,
  SettleOnFork,
} from "@plugins/database/plugins/admin/server";
import { _attempts, _conversations, _tasks } from "../server/internal/tables";
import { PushLedger } from "@plugins/tasks/plugins/tasks-core/server";
import { runTracked } from "@plugins/infra/plugins/runtime-profiler/core";
import { ensurePushLedgerFresh } from "./internal/push-ledger/freshness";
import { pushLedgerReaction } from "./internal/push-ledger/reaction";

export default {
  description:
    "The desktop's push ledger: re-derives `pushes` from main's git history — on read and at boot (PushLedger, memoized on main's tip and the attributable conversation set) and the instant refs/heads/main moves (an in-process ref reaction).",
  register: [pushLedgerReaction],
  contributions: [
    KeepInFork({
      table: _tasks,
      reason: "The task tree every agent works in and reads.",
    }),
    KeepInFork({
      table: _conversations,
      reason:
        "The conversations the task tree and an agent's own history point at.",
    }),
    SettleOnFork({
      column: _attempts.filesPending,
      to: false,
      reason:
        "Pending means the source's spawn has not written the attempt's checkout yet, and only that spawn clears it — in the source, never in the fork. The fork is queued with the worktree's first conversation, so it copies that worktree's own attempt as pending; left so, the worktree's build reads its own checkout as absent for good (no transcript, edited files or commits for its conversations). A copied attempt is never pending in the fork: its files are written (or its spawn failed) on the source's side.",
    }),
    PushLedger.provide({
      // Its own `bg` span, so a caller's span captures none of the
      // reconcile's reads or writes (a value following ledger rows reads the
      // reconcile's inserts through the feed, like any write).
      ensureFresh: () =>
        runTracked("push-ledger.reconcile", async () => {
          await ensurePushLedgerFresh("watched");
        }),
      ensureCurrent: () =>
        runTracked("push-ledger.reconcile", async () => {
          await ensurePushLedgerFresh("git");
        }),
      ensureCovers: (mainSha) =>
        runTracked("push-ledger.reconcile", async () => {
          await ensurePushLedgerFresh({ sha: mainSha });
        }),
    }),
  ],
} satisfies MachinePluginDefinition;
