import { typedParts } from "@plugins/tasks/plugins/task-request/core";
import { useMemo } from "react";
import { asPluginId } from "@plugins/framework/plugins/plugin-id/core";
import { useConfigResult } from "@plugins/config_v2/web";
import {
  foldResource,
  mapResource,
  type ResourceResult,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import { mapRow, useLive } from "@plugins/network/plugins/live/web";
import { useConversation } from "@plugins/conversations/web";
import { subjectLinks } from "@plugins/tasks/plugins/task-subject/core";
import {
  normalizeModelChoice,
  type ModelChoice,
} from "@plugins/conversations/plugins/model-provider/core";
import { useStartThread } from "@plugins/conversations/plugins/agent-thread/web";
import { useFetchEndpoint } from "@plugins/infra/plugins/endpoints/web";
import { attemptRows } from "@plugins/tasks/plugins/tasks-core/core";
import { useSubjectTask } from "@plugins/tasks/plugins/task-subject/web";
import { synthesiseTitleFallback } from "@plugins/tasks/plugins/task-title/core";
import {
  IMAGE_REQUEST_SUBJECT_KIND,
  attachImageRequestEndpoint,
  igrIdKind,
  type ImageOrigin,
  type ImageRequestId,
} from "@plugins/media/plugins/image-gen/plugins/images/core";
import type { GenerationSettings } from "@plugins/media/plugins/image-gen/plugins/providers/core";
import {
  IMAGE_STUDIO_CATEGORY_ID,
  IMAGE_STUDIO_THREAD_PROFILE,
  imageStudioConfig,
  studioThreadFirstPrompt,
  type ThreadFocus,
} from "../../core";

/** The request a thread is about, as the canvas reads it. */
export interface StudioRequest {
  id: ImageRequestId;
  prompt: string;
  model: string;
  settings: GenerationSettings;
  origin: ImageOrigin;
  conversationId: string | null;
}

/**
 * The Studio thread of `request` — its conversation id, or `null` while it
 * has none (D5: a thread starts at the first message):
 *
 * - a Studio request with a conversation: that conversation (a thread the
 *   Studio attached it to, or one it was made in);
 * - otherwise (no conversation yet, or an agent's request — D6, whose own
 *   conversation is never written into): the thread launched about it,
 *   found by its task subject, its latest run.
 */
export function useStudioThreadOf(
  request: StudioRequest,
): ResourceResult<string | null> {
  const own =
    request.origin === "studio" && request.conversationId !== null
      ? request.conversationId
      : null;
  // Read even when the Studio holds the conversation: one small row, and it
  // keeps the answer a derivation of a read (never a hand-made result).
  const task = useSubjectTask({
    kind: IMAGE_REQUEST_SUBJECT_KIND,
    id: request.id,
  });
  const taskId = foldResource(task, {
    loading: () => null,
    error: () => null,
    ready: (t) => t.taskId,
  });
  const attempts = useLive(attemptRows, {
    where: own !== null || taskId === null ? null : { taskId },
  });
  return useMemo((): ResourceResult<string | null> => {
    if (own !== null) return mapResource(task, () => own);
    if (taskId === null) return mapResource(task, () => null);
    return mapResource(attempts, (rows) => {
      const runs = rows
        .flatMap((a) => a.conversations)
        .sort((a, b) => +new Date(a.createdAt) - +new Date(b.createdAt));
      return runs.at(-1)?.id ?? null;
    });
  }, [own, task, taskId, attempts]);
}

/**
 * The request a Studio thread was started about — its task's subject — or
 * `null` for a conversation whose task is about no image request. An
 * agent's request (D6) is the root of its thread without being one of its
 * conversation's requests, so the history reads it from here, whichever
 * request is on stage.
 */
export function useStudioThreadRoot(
  conversationId: string,
): ResourceResult<ImageRequestId | null> {
  const conversation = useConversation(conversationId);
  const taskId = foldResource(conversation, {
    loading: () => null,
    error: () => null,
    ready: (c) => c?.taskId ?? null,
  });
  const link = useLive(subjectLinks, { id: taskId });
  const root = useMemo(
    () =>
      mapRow(link, (row) =>
        row !== null &&
        row.subjectKind === IMAGE_REQUEST_SUBJECT_KIND &&
        igrIdKind.is(row.subjectId)
          ? row.subjectId
          : null,
      ),
    [link],
  );
  return useMemo((): ResourceResult<ImageRequestId | null> => {
    // The link read answers only once the conversation names its task.
    if (conversation.status !== "ready")
      return mapResource(conversation, () => null);
    if (taskId === null) return mapResource(conversation, () => null);
    return root;
  }, [conversation, taskId, root]);
}

/** Why a thread cannot start now, or `null` when it can. */
export type ThreadBlocked = string | null;

/** The thread settings as a start needs them: the model, once known. */
interface ThreadSettings {
  model: ModelChoice | null;
  blocked: ThreadBlocked;
}

/**
 * Start a request's Studio thread: a task in the Image Studio category, about
 * the request (its subject — a second start reuses it), on the configured
 * model, under the thread profile; its first message is the request, the
 * focused image and the user's words. A Studio request with no conversation
 * is then given it (attach), so the gallery links the two.
 */
export function useStartStudioThread(): {
  start: (args: {
    request: StudioRequest;
    focus: ThreadFocus | null;
    words: string;
  }) => Promise<
    | { kind: "ok"; conversationId: string }
    | { kind: "refused"; message: string }
  >;
  blocked: ThreadBlocked;
} {
  const config = useConfigResult(imageStudioConfig);
  const settings = foldResource(config, {
    loading: (): ThreadSettings => ({
      model: null,
      blocked: "Loading settings…",
    }),
    error: (): ThreadSettings => ({
      model: null,
      blocked: "The Image Studio settings could not be read",
    }),
    ready: (c): ThreadSettings => ({
      model: normalizeModelChoice(c.model),
      blocked: null,
    }),
  });
  const { start, availability } = useStartThread({
    filedFrom: asPluginId("apps.image-studio.thread"),
    profile: IMAGE_STUDIO_THREAD_PROFILE,
    categoryId: IMAGE_STUDIO_CATEGORY_ID,
    // Read only once the settings are known: `blocked` holds every start until then.
    model: settings.model ?? "sonnet",
  });
  const fetchEndpoint = useFetchEndpoint();
  const blocked: ThreadBlocked = !availability.available
    ? availability.message
    : settings.blocked;

  return {
    blocked,
    start: async ({ request, focus, words }) => {
      if (blocked !== null) return { kind: "refused", message: blocked };
      const result = await start({
        title: synthesiseTitleFallback(request.prompt),
        // The words are the person's; the request's context around them the app's.
        prompt: {
          text: studioThreadFirstPrompt(request, focus, words),
          personWords: typedParts(words.trim()),
        },
        input: { requestId: request.id },
        subject: { kind: IMAGE_REQUEST_SUBJECT_KIND, id: request.id },
      });
      if (result.kind !== "ok")
        return { kind: "refused", message: result.message };
      const { conversationId } = result.value;
      if (request.origin === "studio" && request.conversationId === null) {
        await fetchEndpoint(
          attachImageRequestEndpoint,
          { id: request.id },
          { body: { conversationId } },
        );
      }
      return { kind: "ok", conversationId };
    },
  };
}
