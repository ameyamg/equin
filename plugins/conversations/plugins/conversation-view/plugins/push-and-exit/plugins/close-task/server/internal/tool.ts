import { z } from "zod";
import { Mcp } from "@plugins/infra/plugins/mcp/server";
import { granted } from "@plugins/tasks/plugins/orchestration/plugins/mandate/server";
import { tasksManage } from "@plugins/tasks/plugins/tasks-core/core";
import { formatCloseTaskAnswer } from "@plugins/tasks/core";
import { closeTask } from "./close-task";

export const closeTaskTool = Mcp.tool({
  name: "close_task",
  when: granted(tasksManage),
  description: `Close a task of your tree whose worker is done but did not exit: its open conversation closes and the task settles exactly as if the worker had called \`exit_clean\` (landed work reads done; finished work with nothing to land is delivered, done).

Use it when a worker handed back with nothing left — the digest reads \`handed back — idle\` — instead of messaging it to exit. Refused, nothing changed, while its agent is working, asking the user or stuck, while its work has not landed on \`main\`, or while it must settle something first (a sidequest it filed still waiting…): the refusal says what; message the worker then. A closed worker still resumes if you message it.

Only a task of your own tree; never your own task.`,
  inputSchema: {
    task_id: z.string().min(1).describe("The task to close."),
  },
  async handler(input, { conversationId }) {
    const text = formatCloseTaskAnswer(
      await closeTask(input.task_id, conversationId),
    );
    return { content: [{ type: "text", text }] };
  },
});
