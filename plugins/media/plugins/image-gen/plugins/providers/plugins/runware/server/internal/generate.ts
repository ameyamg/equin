import { RUNWARE_API_URL } from "@plugins/auth/plugins/runware/core";
import { awakeTimeoutSignal } from "@plugins/packages/plugins/deadline/core";
import type {
  ProviderRequest,
  ProviderResult,
} from "@plugins/media/plugins/image-gen/plugins/providers/server";
import { buildInferenceTask } from "./request";
import { parseInferenceResponse } from "./response";

/**
 * How long one generation may take, in awake time. Runware holds a sync HTTP
 * request up to 120 s and then answers with the task still `processing`; the
 * rest covers uploading reference images and downloading the base64 batch.
 * A bound on a third-party API, not a fix for our own code.
 */
export const GENERATE_BUDGET_MS = 180_000;

/** The Runware key, or `null` when no key is stored. */
export type RunwareKey = () => Promise<string | null>;

export interface GenerateDeps {
  key: RunwareKey;
  /** One HTTP call (the global `fetch`, a fake in tests). */
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  budgetMs: number;
  taskUUID: () => string;
}

/**
 * One generation: a single imageInference task, POSTed once — no retry (a
 * resent sync task runs and bills again). Every answer Runware gives is a
 * `ProviderResult`; the caller aborting `signal` rejects with its reason.
 */
export async function generateWithRunware(
  request: ProviderRequest,
  signal: AbortSignal,
  deps: GenerateDeps,
): Promise<ProviderResult> {
  const apiKey = await deps.key();
  if (apiKey === null)
    return { ok: false, error: { kind: "not-connected" }, costUsd: 0 };
  signal.throwIfAborted();
  const taskUUID = deps.taskUUID();
  const deadline = awakeTimeoutSignal(deps.budgetMs);
  let res: Response;
  let raw: string;
  try {
    res = await deps.fetch(RUNWARE_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(buildInferenceTask(request, taskUUID)),
      signal: AbortSignal.any([signal, deadline]),
    });
    raw = await res.text();
  } catch (err) {
    if (signal.aborted) throw err;
    if (deadline.aborted) {
      return {
        ok: false,
        error: {
          kind: "provider-failed",
          message: `Runware did not answer within ${deps.budgetMs / 1000} s (task ${taskUUID}); it may still finish and be billed on Runware's side — asking again may pay twice`,
          // Not "retry": a resent sync task runs and bills again.
          retryable: false,
        },
        // It may have run: Runware bills a task that runs, answered or not.
        costUsd: null,
      };
    }
    if (err instanceof TypeError) {
      return {
        ok: false,
        error: {
          kind: "provider-failed",
          message: `Could not reach Runware, or the connection dropped (task ${taskUUID}): ${err.message} — if it dropped after the task was sent, asking again may pay twice`,
          // Not "retry": a connection that dropped after the task was sent
          // leaves it running and billed on Runware's side.
          retryable: false,
        },
        costUsd: null,
      };
    }
    throw err;
  }
  return parseInferenceResponse(
    res.status,
    raw,
    taskUUID,
    request.settings.count,
  );
}
