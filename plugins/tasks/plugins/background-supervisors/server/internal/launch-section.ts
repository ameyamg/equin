import { and, eq } from "drizzle-orm";
import { Queue } from "@plugins/conversations/plugins/conversations-view/plugins/queue/server";
import { conversationSectionIdKind } from "@plugins/conversations/plugins/conversations-view/plugins/queue/core";
import { _tasks } from "@plugins/tasks/plugins/tasks-core/server";
import { backgroundSupervisorMandate } from "../../core";
import { _backgroundSupervisors, tasksSupervisor } from "./tables";

/**
 * A role's session lands in the role's queue section: the task is a session
 * root (it states the supervisor-role mandate) and the role it works for has
 * a section. Every other task: no answer.
 */
export const roleSessionLaunchSection = Queue.LaunchSection({
  id: "background-supervisor-session",
  sectionFor: async (taskId, exec) => {
    const [row] = await exec
      .select({ section: _backgroundSupervisors.section })
      .from(_tasks)
      .innerJoin(
        tasksSupervisor.table,
        eq(tasksSupervisor.table.taskId, _tasks.id),
      )
      .innerJoin(
        _backgroundSupervisors,
        eq(_backgroundSupervisors.id, tasksSupervisor.table.supervisor),
      )
      .where(
        and(
          eq(_tasks.id, taskId),
          eq(_tasks.mandateRef, backgroundSupervisorMandate.id),
        ),
      )
      .limit(1);
    const section = row?.section ?? null;
    return section === null ? null : conversationSectionIdKind.key(section);
  },
});
