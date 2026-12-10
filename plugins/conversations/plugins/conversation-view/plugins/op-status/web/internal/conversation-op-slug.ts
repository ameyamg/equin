import { useMemo } from "react";
import { mapRow, useLive } from "@plugins/network/plugins/live/web";
import type { ResourceResult } from "@plugins/network/plugins/live/plugins/live-state/web";
import { conversationWorkspaces } from "@plugins/tasks/plugins/tasks-core/core";
import type { WorkspaceSpec } from "@plugins/conversations/plugins/workspace/core";
import { projectOpSlug } from "@plugins/conversations/plugins/workspace/plugins/repo/plugins/project-runs/core";

/** What the derivation reads of a conversation's `conversationWorkspaces` row. */
export interface ConversationWorkspaceRow {
  readonly attemptId: string;
  readonly worktreePath: string;
  readonly workspace: WorkspaceSpec;
}

/**
 * A checkout's slug: the basename of its path — what the op log files an op
 * run in that checkout under (`opSlug`), and by the basename invariant its
 * attempt id. Derived by hand: no node:path in the browser.
 */
export function slugOf(worktreePath: string): string {
  const parts = worktreePath.split("/").filter(Boolean);
  return parts[parts.length - 1] ?? worktreePath;
}

/**
 * The op slug a conversation's ops are filed under, from its workspace row —
 * the one derivation the banner and the chip match ops by. Per workspace
 * kind (a closed set: the exhaustive switch makes a new kind a type error
 * here until it says where its ops go):
 *
 * - worktree / scratch: the checkout's basename — `./equin build|check|test`
 *   run from inside it record under it.
 * - repo: the project runner's slug (`projectOpSlug`, project-runs core) —
 *   `run_project_command` and the land's check run in the attempt's checkout
 *   of the project and record under `repo-<project>-<attemptId>`, never the
 *   checkout's basename. Main's `repo-<project>-main` matches no conversation.
 */
export function conversationOpSlugOf(row: ConversationWorkspaceRow): string {
  const ws = row.workspace;
  switch (ws.kind) {
    case "worktree":
    case "scratch":
      return slugOf(row.worktreePath);
    case "repo":
      return projectOpSlug(ws.project, row.attemptId);
  }
}

/**
 * The op slug a conversation's ops are filed under, read live off tasks-core's
 * `conversationWorkspaces` (its attempt's workspace and checkout). A read, so
 * "the workspace has not loaded yet" never reaches a caller as a slug that
 * matches nothing (an idle chip); a ready `null` is a conversation with no
 * row.
 */
export function useConversationOpSlug(
  conversationId: string,
): ResourceResult<string | null> {
  const row = useLive(conversationWorkspaces, { id: conversationId });
  return useMemo(
    () => mapRow(row, (r) => (r ? conversationOpSlugOf(r) : null)),
    [row],
  );
}
