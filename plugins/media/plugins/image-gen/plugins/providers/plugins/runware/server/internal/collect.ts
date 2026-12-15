import { RUNWARE_API_URL } from "@plugins/auth/plugins/runware/core";
import { awakeTimeoutSignal } from "@plugins/packages/plugins/deadline/core";
import type {
  CollectRequest,
  ProviderHandoff,
  ProviderResult,
} from "@plugins/media/plugins/image-gen/plugins/providers/server";
import type { GenerateDeps } from "./generate";
import { isNetworkFailure } from "./network-failure";
import {
  batchOf,
  handoff,
  readTaskAnswer,
  runwareTicket,
  type FetchedRow,
  type RunwareTicket,
} from "./response";

/**
 * How long one `getResponse` call (and the download of its images) may take,
 * in awake time. A bound on a third-party API; a call that misses it is
 * asked again at the next check.
 */
export const COLLECT_BUDGET_MS = 30_000;

/**
 * How long Runware may answer `taskNotFound` for a task it was handed: it can
 * in its first seconds ("read again before you conclude it is lost" —
 * runware.ai/docs/models-api/task-details; its SDK waits 30 s too).
 */
export const UNKNOWN_TASK_GRACE_MS = 30_000;

/** What a collect needs: generate's dependencies (a separate budget). */
export type CollectDeps = Omit<GenerateDeps, "budgetMs" | "taskUUID"> & {
  budgetMs: number;
};

/**
 * Asks Runware once about a handed-off task (`getResponse` by its UUID —
 * free, it runs nothing): its images, once every one is done; another
 * handoff while it runs, or while Runware cannot be asked (no answer in
 * time, a dropped connection, 429, 5xx — the next check asks again; the
 * request's own deadline bounds it all). The task was accepted, so a failure
 * here is of unknown cost (`null`): Runware billed it if it ran.
 */
export async function collectFromRunware(
  request: CollectRequest,
  signal: AbortSignal,
  deps: CollectDeps,
): Promise<ProviderResult | ProviderHandoff> {
  const ticket = runwareTicket(request.ticket);
  const again = (): ProviderHandoff =>
    handoff({ ...ticket, checks: ticket.checks + 1 });
  const key = await deps.key();
  if (key.kind === "none") {
    return { ok: false, error: { kind: "not-connected" }, costUsd: null };
  }
  // Central offline: the task runs on regardless, ask again next check.
  if (key.kind === "unavailable") return again();
  const apiKey = key.key;
  signal.throwIfAborted();
  const deadline = awakeTimeoutSignal(deps.budgetMs);
  const bounded = AbortSignal.any([signal, deadline]);
  let res: Response;
  let raw: string;
  try {
    res = await deps.fetch(RUNWARE_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify([
        { taskType: "getResponse", taskUUID: ticket.taskUUID },
      ]),
      signal: bounded,
    });
    raw = await res.text();
  } catch (err) {
    if (signal.aborted) throw err;
    if (deadline.aborted || isNetworkFailure(err)) return again();
    throw err;
  }
  if (res.status === 429 || res.status >= 500) return again();
  if (res.status === 401) {
    return { ok: false, error: { kind: "key-refused" }, costUsd: null };
  }
  const answer = readTaskAnswer(res.status, raw, ticket.taskUUID, true);
  if (answer.kind === "processing") return again();
  if (answer.kind === "failed") {
    if (answer.code === "taskNotFound") return unknownTask(ticket, deps, again);
    return answer.result;
  }
  const fetched: FetchedRow[] = [];
  for (const row of answer.rows) {
    if (row.imageBase64Data !== undefined) {
      fetched.push({
        row,
        bytes: new Uint8Array(Buffer.from(row.imageBase64Data, "base64")),
      });
      continue;
    }
    const url = row.imageURL;
    if (url === undefined) throw new Error("unreachable: the row schema");
    const got = await download(url, bounded, deps);
    if (got.kind === "again") {
      if (signal.aborted) signal.throwIfAborted();
      // The task is done and its image kept at Runware (7 days): the next
      // check downloads it again.
      return again();
    }
    if (got.kind === "gone") {
      return {
        ok: false,
        error: {
          kind: "provider-failed",
          message: `Runware's image of task ${ticket.taskUUID} could not be downloaded: ${got.message}`,
          retryable: false,
        },
        costUsd: null,
      };
    }
    fetched.push({ row, bytes: got.bytes });
  }
  return batchOf(fetched, answer.error, res.status, request.settings.count);
}

/**
 * Runware does not know the task: in its first seconds that may be its own
 * lag (asked again); later, the task never reached Runware, or ran as a sync
 * task whose answer was lost — Runware keeps no async record of those.
 */
function unknownTask(
  ticket: RunwareTicket,
  deps: CollectDeps,
  again: () => ProviderHandoff,
): ProviderResult | ProviderHandoff {
  if (deps.now() - ticket.sinceMs < UNKNOWN_TASK_GRACE_MS) return again();
  return {
    ok: false,
    error: {
      kind: "provider-failed",
      message: `Runware does not know task ${ticket.taskUUID}: it never reached Runware, or ran without Runware keeping its result (a dropped connection) — if it ran, it was billed; asking again may pay twice`,
      retryable: false,
    },
    costUsd: null,
  };
}

/**
 * One image's bytes from its Runware URL: `again` when it could not be read
 * now (no answer in time, a dropped connection, 429, 5xx), `gone` when
 * Runware refuses it (another 4xx — an expired or unknown URL).
 */
async function download(
  url: string,
  signal: AbortSignal,
  deps: CollectDeps,
): Promise<
  | { kind: "bytes"; bytes: Uint8Array }
  | { kind: "again" }
  | { kind: "gone"; message: string }
> {
  if (!url.startsWith("https://")) {
    throw new Error(`Runware answered an image URL that is not https: ${url}`);
  }
  try {
    const res = await deps.fetch(url, { method: "GET", signal });
    if (!res.ok) {
      await res.body?.cancel();
      if (res.status === 429 || res.status >= 500) return { kind: "again" };
      return { kind: "gone", message: `${url} answered HTTP ${res.status}` };
    }
    return { kind: "bytes", bytes: new Uint8Array(await res.arrayBuffer()) };
  } catch (err) {
    if (signal.aborted || isNetworkFailure(err)) return { kind: "again" };
    throw err;
  }
}
