import { inArray } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { _tasks } from "@plugins/tasks/plugins/tasks-core/server";
import { TreeDigest } from "@plugins/tasks/plugins/orchestration/plugins/tree-digest/server";
import { whoAsked, WHO_ASKED_WORDS } from "../../core";
import { _tasksUserRequestExt } from "./tables";

/**
 * Who asked for each digested task, as a tree-line word (`user filed`,
 * `user asked`, `agent-filed`): what the tooling recorded, so a supervisor
 * ranking its tree reads the fact rather than the task's prose.
 */
export const whoAskedDigestAnnotation = TreeDigest.Annotation({
  id: "who-asked",
  async annotate(tasks) {
    if (tasks.length === 0) return new Map();
    const ids = tasks.map((t) => t.id);
    const [authors, requests] = await Promise.all([
      db
        .select({ id: _tasks.id, authorKind: _tasks.authorKind })
        .from(_tasks)
        .where(inArray(_tasks.id, ids)),
      db
        .select({ taskId: _tasksUserRequestExt.taskId })
        .from(_tasksUserRequestExt)
        .where(inArray(_tasksUserRequestExt.taskId, ids)),
    ]);
    const requested = new Set(requests.map((r) => r.taskId));
    const out = new Map<string, readonly string[]>();
    for (const a of authors) {
      const word = WHO_ASKED_WORDS[whoAsked(a.authorKind, requested.has(a.id))];
      if (word !== null) out.set(a.id, [word]);
    }
    return out;
  },
});
