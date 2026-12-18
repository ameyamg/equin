import { asPluginId } from "@plugins/framework/plugins/plugin-id/core";
import { interactiveMandate } from "@plugins/tasks/plugins/mandate-presets/core";
import { createTask, getTask } from "@plugins/tasks/plugins/tasks-core/server";
import { setTaskCategory } from "@plugins/tasks/plugins/task-category/server";
import {
  findSubjectTask,
  setTaskSubject,
  withSubjectLock,
} from "@plugins/tasks/plugins/task-subject/server";
import { resolveLaunchOptions } from "@plugins/tasks/plugins/launch-options/server";
import { launchTaskNow } from "@plugins/conversations/server";
import { HttpError } from "@plugins/infra/plugins/endpoints/core";
import { implementMachine } from "@plugins/infra/plugins/endpoints/machine";
import { assertClaudeCodeReady } from "@plugins/infra/plugins/claude-cli/plugins/availability/server";
import { synthesiseTitleFallback } from "@plugins/tasks/plugins/task-title/core";
import { scheduleTaskTitleUpdate } from "@plugins/tasks/plugins/task-title/server";
import { launchTask } from "../../core/endpoints";
import { missingPersonWord } from "@plugins/tasks/plugins/task-request/core";
import {
  recordDescriptionWords,
  recordLaunchWords,
} from "@plugins/tasks/plugins/task-request/server";

// File a task with its launch options, and start it now — the operation the
// auto-start queue performs, invoked inline instead of from a job. So a launch
// always has its task up front, carrying the options it was launched with
// (preprompt, thinking mode, model), instead of an implicit "Untitled" task
// minted afterwards with none.
//
// The options are applied first and the launch claimed after: an apply only
// writes its value (TaskLaunchServerEntry.apply) — auto-start's records the
// model on the marker, which the claim below consumes — so this is the only
// runner, and the launch reads every option already written.
//
// Two transactions, deliberately: the task and its options commit before the
// launch claims. A crash in between leaves a filed task still carrying its
// marker, so on main the boot reconcile finishes the launch the user asked for;
// with auto-start Off there is no marker and it stays a filed, unstarted task —
// a normal, visible state.
export const handleLaunchTask = implementMachine(
  launchTask,
  async ({ body }) => {
    // Before any task exists, so an unknown id or a bad value leaves nothing
    // half-filed behind.
    const resolved = resolveLaunchOptions(body.options, "launch");
    const missing = missingPersonWord(body.prompt, body.personWords);
    if (missing !== null)
      throw new HttpError(
        400,
        `personWords ${JSON.stringify(missing)} is not part of the prompt`,
      );
    const launchedFrom = asPluginId(body.launchedFrom);
    // Likewise a machine that cannot run the agent: refused before the task is
    // filed, or its marker would launch it by itself the moment Claude Code
    // became ready — long after the user was told it failed.
    await assertClaudeCodeReady();

    let taskId: string;
    if ("id" in body.task) {
      // Fail loudly on a dangling id: otherwise it reads as unarmed below and
      // answers `started: false` for a task that does not exist.
      const existing = await getTask(body.task.id);
      if (!existing) throw new HttpError(400, `task ${body.task.id} not found`);
      taskId = existing.id;
    } else {
      const { title, categoryId, subject, filedFrom } = body.task;
      // A title derived from a typed prompt is made here, the way every filed
      // task is titled (chips read as their labels), and handed to the title
      // model, whose upgrade replaces exactly this fallback.
      const derivedFrom = typeof title === "string" ? null : title.derivedFrom;
      const fallback =
        derivedFrom === null ? null : synthesiseTitleFallback(derivedFrom);
      const file = async (): Promise<string> => {
        const task = await createTask({
          title: typeof title === "string" ? title : fallback || "Untitled",
          titleAuto: true,
          description: body.prompt,
          filing: {
            author: { kind: "human" },
            filedFrom: asPluginId(filedFrom),
          },
          mandate: interactiveMandate,
      });
        // The new task's description IS the prompt: what the person typed of
        // it stays theirs while the description is unchanged (so a later
        // launch from the task, or their own edit of it, still counts).
        await recordDescriptionWords(task.id, {
          description: body.prompt,
          parts: body.personWords,
        });
      await setTaskCategory(task.id, categoryId);
        if (derivedFrom !== null && fallback)
          await scheduleTaskTitleUpdate(task.id, derivedFrom, fallback);
      return task.id;
    };
    // About a subject: its live task is THE task — a second Investigate on
    // the same failed run starts a fresh attempt under it rather than filing a
    // duplicate. Held under the subject's lock, so two launches at once file
    // one task.
    taskId = subject
      ? await withSubjectLock(subject, async () => {
          const existing = await findSubjectTask(subject);
          if (existing) return existing;
          const id = await file();
          await setTaskSubject(id, subject);
          return id;
        })
      : await file();
  }

    for (const { entry, value } of resolved) {
      await entry.apply({ taskId, armedFrom: launchedFrom }, value);
    }

    // The words a person typed into this prompt, on the task before its
    // agent starts — what lets that agent cite them as the user's ask.
    await recordLaunchWords(taskId, {
      prompt: body.prompt,
      parts: body.personWords,
    });

    // `prepareConversation` reads the preprompt and thinking mode off the rows
    // the applies just wrote, so they need no threading here.
    // `launch`: the user is asking for a run, even of a task that already has
    // one — a second "Fix this crash" reuses the report's live task, and must
    // start a fresh attempt under it rather than being refused as "already
    // started".
    const result = await launchTaskNow(taskId, {
      prompt: body.prompt,
      cause: "direct",
      launchedFrom,
      ifAlreadyStarted: "launch",
      shownByLauncher: body.shownByLauncher,
    });
    return result.started
      ? { started: true as const, conversation: result.conversation }
      : { started: false as const, taskId };
  },
);
