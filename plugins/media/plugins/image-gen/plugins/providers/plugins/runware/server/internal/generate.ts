import { RUNWARE_API_URL } from "@plugins/auth/plugins/runware/core";
import { awakeTimeoutSignal } from "@plugins/packages/plugins/deadline/core";
import type {
  ProviderHandoff,
  ProviderRequest,
  ProviderResult,
} from "@plugins/media/plugins/image-gen/plugins/providers/server";
import { isNetworkFailure } from "./network-failure";
import { buildInferenceTask } from "./request";
import { handoff, parseInferenceResponse } from "./response";

/**
 * How long one generation call may take, in awake time. Runware holds a sync
 * HTTP request up to 120 s and then answers with the task still
 * `processing` (handed off); the rest covers uploading reference images and
 * downloading the base64 batch. A bound on a third-party API, not a fix for
 * our own code.
 */
export const GENERATE_BUDGET_MS = 180_000;

/**
 * The Runware key: stored (`key`), not stored (`none`), or not readable now
 * (`unavailable`: central offline — a fault for a new generation, a reason
 * to ask again for a task already running).
 */
export type RunwareKey = () => Promise<
  | { kind: "key"; key: string }
  | { kind: "none" }
  | { kind: "unavailable"; message: string }
>;

export interface GenerateDeps {
  key: RunwareKey;
  /** One HTTP call (the global `fetch`, a fake in tests). */
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  budgetMs: number;
  taskUUID: () => string;
  /** The wall clock, epoch ms — stamped on a handoff's ticket. */
  now: () => number;
}

/**
 * One generation: a single imageInference task, POSTed once — no retry (a
 * resent sync task runs and bills again). Every answer Runware gives is a
 * `ProviderResult`, or a handoff when the task outlived Runware's 120 s sync
 * window. Once the POST has started, any end of the call without an answer —
 * our own deadline, a dropped connection, the caller aborting `signal` (its
 * outer bound, a stopping server) — leaves a task that may be running and
 * billed on Runware's side, so it is handed off too: collected by its UUID,
 * never sent again. The caller aborting before the POST rejects with its
 * reason.
 */
export async function generateWithRunware(
  request: ProviderRequest,
  signal: AbortSignal,
  deps: GenerateDeps,
): Promise<ProviderResult | ProviderHandoff> {
  const key = await deps.key();
  if (key.kind === "none")
    return { ok: false, error: { kind: "not-connected" }, costUsd: 0 };
  if (key.kind === "unavailable") {
    throw new Error(`Runware key unavailable: ${key.message}`);
  }
  const apiKey = key.key;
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
    // No answer in time, the connection failed, or the caller stopped
    // waiting: the task may have been sent and be running (and billed) on
    // Runware's side. Asking about it by its UUID finds out; sending it again
    // would pay twice.
    if (signal.aborted || deadline.aborted || isNetworkFailure(err)) {
      return handoff({ taskUUID, checks: 0, sinceMs: deps.now() });
    }
    throw err;
  }
  return parseInferenceResponse(
    res.status,
    raw,
    taskUUID,
    request.settings.count,
    deps.now(),
  );
}
