/**
 * The popup, opened again after the self-update's reload.
 *
 * Reloading the extension (`self-update.ts`) closes the popup the person just
 * opened: until 2026-12-18 they saw nothing and had to click the toolbar
 * button a second time, on the first open after every build that changed the
 * shell (8 times in 18 days, read from the popup traces). So the popup leaves
 * a request before it reloads, and the worker the reload starts opens the
 * popup again (`chrome.action.openPopup()`): one click, one popup, on the new
 * build.
 *
 * The request is in `chrome.storage.local`: it must outlive the reload
 * (`storage.session` is emptied by one) and be read by the worker (which has
 * no `localStorage`). What the worker did with it is kept beside it for the
 * reopened popup's trace — the worker has no log of its own.
 */
import { z } from "zod";
import { wallNow } from "@plugins/packages/plugins/deadline/core";
import { chrome, errorText, EXTENSION_BUILD } from "./chrome-api";

const REQUEST_KEY = "self-update.reopen";
const OUTCOME_KEY = "self-update.reopened";

/**
 * How long a request stands. A reload brings the worker back in well under a
 * second; a request older than this is one whose reload never landed (Chrome
 * quit, the extension disabled), and the worker that finds it later — on any
 * wake — must not open a popup nobody asked for. A bound on Chrome's reload,
 * which the shell does not control.
 */
const REQUEST_TTL_MS = 10_000;

const RequestSchema = z.object({
  /** The build that asked: the one the reload brings in. */
  build: z.string(),
  askedAt: z.number(),
});

const OutcomeSchema = z.object({
  /** ms from the request to the worker's answer. */
  afterMs: z.number(),
  /** `null`: Chrome opened the popup; else why it refused. */
  refusal: z.string().nullable(),
});

/**
 * Ask for the popup to be opened again once the extension has reloaded onto
 * `build` (the popup's own; the build on disk, when the worker reloads to
 * apply a held update — `held-update.ts`). Under a manifest from before the
 * `storage` permission there is nowhere to leave the request: the reload
 * then closes the popup as it always did.
 */
export async function askReopen(build: string): Promise<void> {
  await chrome.storage?.local.set({
    [REQUEST_KEY]: {
      build,
      askedAt: wallNow("expiry"),
    } satisfies z.infer<typeof RequestSchema>,
  });
}

/**
 * The worker's start: open the popup when a popup of this build asked for it
 * before reloading. The request is taken first, so one request opens one
 * popup however often the worker restarts.
 */
export async function reopenIfAsked(): Promise<void> {
  const local = chrome.storage?.local;
  if (local === undefined) return;
  const raw = (await local.get(REQUEST_KEY))[REQUEST_KEY];
  if (raw === undefined) return;
  await local.remove(REQUEST_KEY);
  const request = RequestSchema.parse(raw);
  const afterMs = wallNow("expiry") - request.askedAt;
  // Another build's request, or one whose reload never landed: not ours to
  // answer.
  if (request.build !== EXTENSION_BUILD || afterMs > REQUEST_TTL_MS) return;
  const outcome = (refusal: string | null): Promise<void> =>
    local.set({
      [OUTCOME_KEY]: { afterMs, refusal } satisfies z.infer<
        typeof OutcomeSchema
      >,
    });
  // Written before the popup opens: it reads the outcome as it starts.
  await outcome(null);
  try {
    await chrome.action.openPopup();
  } catch (err) {
    // Chrome refuses when no browser window has focus (the person moved on
    // during the reload). Kept for the next popup's trace, which logs it.
    await outcome(errorText(err));
  }
}

/** What the worker did with the last request, in words for the popup's
 *  trace; handed over once. `null`: this popup follows no reload. */
export async function takeReopenOutcome(): Promise<string | null> {
  const local = chrome.storage?.local;
  if (local === undefined) return null;
  const raw = (await local.get(OUTCOME_KEY))[OUTCOME_KEY];
  if (raw === undefined) return null;
  await local.remove(OUTCOME_KEY);
  const outcome = OutcomeSchema.parse(raw);
  return outcome.refusal === null
    ? `by the worker ${outcome.afterMs} ms after the reload was asked`
    : `refused ${outcome.afterMs} ms after the reload was asked: ${outcome.refusal}`;
}
