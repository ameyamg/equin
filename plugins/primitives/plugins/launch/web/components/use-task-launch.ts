import type { PluginId } from "@plugins/framework/plugins/plugin-id/core";
import {
  useFetchEndpoint,
  useMachineAvailability,
} from "@plugins/infra/plugins/endpoints/web";
import type { MachineResult } from "@plugins/infra/plugins/endpoints/core";
import {
  useOpenPane,
  type PaneOpenMode,
} from "@plugins/primitives/plugins/pane/web";
import { conversationPane } from "@plugins/conversations/plugins/conversation-view/web";
import {
  TaskLaunch,
  pickKnownOptions,
  useLaunchOptionDefaults,
  type LaunchOptionValues,
} from "@plugins/tasks/plugins/launch-options/web";
import type {
  LaunchOptionDef,
  LaunchOptionSetting,
} from "@plugins/tasks/plugins/launch-options/core";
import { launchTask, type LaunchTaskResponse } from "@plugins/tasks/core";
import { typedParts } from "@plugins/tasks/plugins/task-request/core";
import type { TaskSubject } from "@plugins/tasks/plugins/task-subject/core";

/**
 * The task a launch runs: one that exists, or a new one filed under a category.
 * Either way the launch names the surface it comes from — the conversation's
 * `launchedFrom` (a new task's is the surface filing it).
 */
export type TaskLaunchTarget =
  | {
      id: string;
      /** The plugin id of the surface launching it (the conversation's `launchedFrom`). */
      launchedFrom: PluginId;
    }
  | {
      /** A written title, or `{ derivedFrom }` — the prompt text the server titles it from. */
      title: string | { derivedFrom: string };
      categoryId: string;
      subject?: TaskSubject;
      /** The plugin id of the surface filing it (the task's `filedFrom`). */
      filedFrom: PluginId;
    };

/**
 * A launch's first message and the parts of it a person typed — the whole of
 * a prompt they wrote, the typed context of a form that wraps it in a
 * template, none (`[]`) for text the app wrote. Required, so every launch
 * surface says which: the server records the typed parts on the task, the
 * only thing that lets its agent cite the prompt as the user's ask
 * (tasks/task-request). Each part must appear verbatim in `text`.
 */
export interface LaunchPrompt {
  text: string;
  personWords: readonly string[];
}

/** A prompt the person typed (a composer's text, sent as is): all of it but
 *  its `<ui-context>` chips (task-request's `typedParts`). */
export function typedPrompt(text: string): LaunchPrompt {
  return { text, personWords: typedParts(text) };
}

export interface UseTaskLaunchOptions {
  /** Whether a launch that started also OPENS its conversation. Default `false`. */
  openAfterLaunch?: boolean;
  /**
   * Whether the HOST shows the started conversation itself (an embedded thread)
   * without opening it. Like `openAfterLaunch`, it makes the launch's
   * "Conversation started" notification quiet (bell only, no toast): the user is
   * already looking at the conversation. Default `false`.
   */
  hostShowsConversation?: boolean;
  /** Where that conversation opens, when it does. Default `"push"`. */
  openMode?: PaneOpenMode;
  /**
   * Launch options the HOST sets on the task itself (before the launch), so
   * they are never sent: sending the user's value — or its default — would
   * overwrite the host's. See `LaunchAgentFormProps.ownedOptions`.
   */
  ownedOptions?: readonly LaunchOptionDef<unknown>[];
}

/**
 * The launch half every task-launch surface shares — the launch popover's form
 * and the agent manager's home prompt alike.
 *
 * `resolveOptions` reads the options the user picked through to the registry's
 * defaults, so an option registered after mount is still sent with its seed and
 * a host stores only what the user changed. `launch` files the task carrying
 * those options and starts it now (`POST /api/tasks/launch`), then opens the
 * conversation it started when the host asked for that. `hostSet` carries the
 * options the HOST decides that have no control (`launchOptionSetting`) — not
 * in the composer's registry, so they skip its known-option filter and are sent
 * as set. `started: false` comes
 * back as an outcome, not a failure: the user picked Off on the run pill.
 *
 * Launching needs the computer (`launchTask` is `needsMachine`): `availability`
 * says whether this subtree can, for the host to disable its control with the
 * message before a click, and `launch` answers the `MachineResult`.
 */
export function useTaskLaunch({
  openAfterLaunch = false,
  hostShowsConversation = false,
  openMode = "push",
  ownedOptions = [],
}: UseTaskLaunchOptions = {}) {
  const defaults = useLaunchOptionDefaults();
  const owned = new Set(ownedOptions.map((o) => o.id));
  const registered = TaskLaunch.Option.useContributions().filter(
    (o) => !owned.has(o.id),
  );
  const openPane = useOpenPane();
  const fetchEndpoint = useFetchEndpoint();
  const availability = useMachineAvailability(launchTask);

  const resolveOptions = (picked: LaunchOptionValues): LaunchOptionValues => ({
    ...defaults,
    ...picked,
  });

  const launch = async (
    prompt: LaunchPrompt,
    picked: LaunchOptionValues,
    task: TaskLaunchTarget,
    hostSet: readonly LaunchOptionSetting[] = [],
  ): Promise<MachineResult<LaunchTaskResponse>> => {
    const result = await fetchEndpoint(
      launchTask,
      {},
      {
        body: {
          prompt: prompt.text,
          personWords: [...prompt.personWords],
          options: {
            ...pickKnownOptions(resolveOptions(picked), registered),
            ...Object.fromEntries(hostSet.map((o) => [o.id, o.value])),
          },
          task:
            "id" in task
              ? { id: task.id }
              : {
                  title: task.title,
                  categoryId: task.categoryId,
                  subject: task.subject,
                  filedFrom: task.filedFrom,
                },
          shownByLauncher: openAfterLaunch || hostShowsConversation,
          launchedFrom: "id" in task ? task.launchedFrom : task.filedFrom,
        },
      },
    );
    if (result.kind === "ok" && result.value.started && openAfterLaunch)
      openPane(
        conversationPane,
        { convId: result.value.conversation.id },
        { mode: openMode },
      );
    return result;
  };

  return { resolveOptions, launch, availability };
}
