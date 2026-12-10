import { eq, sql } from "drizzle-orm";
import type { Conversation } from "../schema";
import { db } from "@plugins/database/server";
import { _attemptDeliveries, _attempts, _conversations } from "../tables";
import { withTaskStatusChange } from "../status-scope";
import { WORKSPACE_KINDS } from "@plugins/conversations/plugins/workspace/core";

/**
 * What a landed delivery is: a scratch workspace handing its work over (it
 * has no git), or a repo workspace fast-forwarding its repository's `main`
 * (the `land` tool) to `sha`.
 */
export type LandedDelivery =
  | { basis: "scratch"; summary: string }
  | { basis: "landed"; summary: string; sha: string };

/**
 * Record that a conversation delivered its work where it has no equin push —
 * this row is its "landed" fact where a worktree's is a push: once no agent
 * is working on the attempt (its turn ended, or its conversation hibernated
 * or closed) it reads `completed`, and its task `done` — the conversation may
 * stay open for a follow-up (derived.ts, rollup-spec.ts `attempt_push_agg`).
 * A fact, never a status (I6).
 *
 * Idempotent per attempt: a second delivery replaces the summary (and sha)
 * and keeps the first instant. Throws for an unknown conversation, and for
 * one whose workspace lands by `./equin push` (a worktree delivers by pushing).
 */
export async function recordDelivery(
  conversationId: string,
  delivery: LandedDelivery,
): Promise<void> {
  const [row] = await db
    .select({
      attemptId: _attempts.id,
      taskId: _attempts.taskId,
      workspace: _attempts.workspace,
    })
    .from(_conversations)
    .innerJoin(_attempts, eq(_attempts.id, _conversations.attemptId))
    .where(eq(_conversations.id, conversationId))
    .limit(1);
  if (!row) throw new Error(`Unknown conversation "${conversationId}"`);
  if (WORKSPACE_KINDS[row.workspace.kind].lands === "equin-push") {
    throw new Error(
      `Conversation ${conversationId} runs in a ${row.workspace.kind} workspace, which delivers by pushing, not by a recorded delivery`,
    );
  }
  await withTaskStatusChange(row.taskId, db, async () => {
    await db
      .insert(_attemptDeliveries)
      .values({
        attemptId: row.attemptId,
        conversationId,
        summary: delivery.summary,
        basis: delivery.basis,
        sha: delivery.basis === "landed" ? delivery.sha : null,
      })
      .onConflictDoUpdate({
        target: _attemptDeliveries.attemptId,
        set: {
          conversationId: sql`excluded.conversation_id`,
          summary: sql`excluded.summary`,
          basis: sql`excluded.basis`,
          sha: sql`excluded.sha`,
        },
      });
  });
}

/**
 * Record that `conversation`'s agent closed its run as finished with nothing
 * to land — non-code work (an investigation, a filed issue, a design): the
 * run itself is the outcome. Like a scratch delivery, once the conversation
 * closes the attempt reads `completed` and its task `done`.
 *
 * Unlike one, it lasts only until a new run begins on the task: the
 * `tasks.finished-run` trigger (finished-run-triggers.ts) deletes it the
 * moment a new run begins on the task (a conversation inserted, a closed one
 * reopened, one moved onto it), so a resumed, forked or relaunched run reads
 * `in_progress` (never `done` over uncommitted
 * work, never a `pushed` it did not make) and a later Drop & Close can drop
 * it. Kept in the database, so no resume path can forget it.
 *
 * The caller vouches the attempt's git standing was MEASURED `none` — tasks-core
 * cannot read git (attempt-work sits above it). Not exported from the barrel:
 * its one route is `deliverTaskIfNoActiveSibling`, which only drop-and-exit's
 * `settleTaskOnExit` calls, after measuring. No flaw: the measurement is a git
 * read the layer below git cannot make.
 */
export async function recordFinishedRun(
  conversation: Conversation,
  { summary }: { summary: string },
): Promise<void> {
  await withTaskStatusChange(conversation.taskId, db, async () => {
    await db
      .insert(_attemptDeliveries)
      .values({
        attemptId: conversation.attemptId,
        conversationId: conversation.id,
        summary,
        basis: "nothing-to-land",
        sha: null,
      })
      .onConflictDoUpdate({
        target: _attemptDeliveries.attemptId,
        set: {
          conversationId: sql`excluded.conversation_id`,
          summary: sql`excluded.summary`,
          basis: sql`excluded.basis`,
          sha: sql`excluded.sha`,
        },
      });
  });
}
