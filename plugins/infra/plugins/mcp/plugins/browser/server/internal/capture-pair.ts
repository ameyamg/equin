import {
  withColorSchemeFlag,
  type DocumentColorScheme,
} from "@plugins/primitives/plugins/dom/plugins/document-scheme/core";
import { servedGatewayPort } from "@plugins/infra/plugins/launcher/plugins/gateway-port/core";
import {
  MAIN_WORKTREE_NAME,
  namespaceUrl,
} from "@plugins/infra/plugins/namespace/core";
import type { HostCaptureShot } from "../../shared/protocol";
import {
  awaitHostCaptureRun,
  peekHostCaptureRun,
  startHostCaptureRun,
} from "./host-client";
import { resolveTarget } from "./target";

/** What to capture: one route of the app, at one viewport, in one scheme. */
export interface CapturePairRequest {
  /** A route of the app (`/agents/…`), captured on main and on this build. */
  route: string;
  width: number;
  height: number;
  /**
   * The scheme both pages are shown in — forced for those two pages only
   * (`?color-scheme=`, primitives/dom/document-scheme), no setting written.
   * Absent: each page wears the user's own colour-mode setting, and a
   * `system` one resolves light.
   */
  colorScheme?: DocumentColorScheme;
}

/** One captured page: PNG bytes and where it ended. */
export interface CapturedPage {
  png: Uint8Array;
  /** Where the page ended (after redirects). */
  url: string;
  httpStatus: number | null;
  /** Loaders still visible at the readiness deadline (captured anyway). */
  stillBusy: string[];
  /**
   * Forced to a scheme, the page drew the other — why, in words. Only the
   * before (main) is ever captured so; an after that did fails the capture.
   */
  wrongScheme: string | null;
}

export interface CapturedPair {
  before: CapturedPage;
  after: CapturedPage;
  /** How long the capture queued for a browser slot. */
  slotWaitedMs: number;
}

/**
 * This conversation's build has no deploy yet — the "after" has nowhere to be
 * captured from. Never derived from a name (that would capture main twice).
 */
export class UnbuiltCheckoutError extends Error {}

/**
 * Start capturing `route` on MAIN (the before) and on THIS conversation's own
 * build (the after) at the same viewport and colour scheme, in the
 * conversation's agent-browser session — each in a throwaway page (its tabs
 * untouched), each once ready by the e2e harness's rule (painted, network
 * idle, no loader). Answers the capture's RUN id at once: the capture goes on
 * in the agent-browser host, which outlives this backend, and
 * {@link awaitCapturePair} waits on it — from this backend, or from the next
 * one after a switch (report-1795631244-jxa565: a capture waiting out two
 * pages' loaders held a main switch's drain 30 s and was cut).
 *
 * `caller` is handed back with the outcome, untouched: what the caller needs
 * to finish (the host keeps it with the run).
 *
 * Throws `UnbuiltCheckoutError` while the conversation's checkout has no
 * deploy and `HostCannotCaptureError` when the machine's host predates
 * capture runs. Both URLs are resolved here: the host has no database.
 */
export async function startCapturePair(
  conversationId: string,
  request: CapturePairRequest,
  caller: unknown,
): Promise<string> {
  if (!request.route.startsWith("/")) {
    throw new Error(
      `"${request.route}" is not a route — pass the app path, starting with "/" (e.g. "/agents").`,
    );
  }
  const target = await resolveTarget(conversationId);
  if (target.kind === "unbuilt") {
    throw new UnbuiltCheckoutError(
      `This conversation's checkout (${target.checkout}) has no build yet, so there is no "after" to capture. ` +
        "Run `./equin build` first, then call again.",
    );
  }
  const pageUrl = (origin: string) =>
    request.colorScheme === undefined
      ? `${origin}${request.route}`
      : withColorSchemeFlag(`${origin}${request.route}`, request.colorScheme);
  const mainOrigin = namespaceUrl(MAIN_WORKTREE_NAME, "", servedGatewayPort());
  return startHostCaptureRun({
    conversationId,
    target,
    urls: [pageUrl(mainOrigin), pageUrl(target.origin)],
    viewport: { width: request.width, height: request.height },
    colorScheme: request.colorScheme ?? "light",
    caller,
  });
}

/** Where a capture run stands, or `unknown` (not this conversation's, or the host restarted). */
export type CapturePairStanding =
  | { kind: "unknown" }
  | { kind: "known"; startedAt: number; phase: string; ended: boolean };

export function peekCapturePair(
  runId: string,
  conversationId: string,
): Promise<CapturePairStanding> {
  return peekHostCaptureRun({ runId, conversationId });
}

/** A capture run's outcome, with the `caller` its start handed over. */
export type CapturePairOutcome =
  | { kind: "unknown" }
  | { kind: "done"; pair: CapturedPair; caller: unknown }
  /** The capture's own failure: a page that never painted, a navigation timed out. */
  | { kind: "failed"; error: string; caller: unknown };

/**
 * Wait for a capture run until it ends or `until` aborts — then `null`, the
 * capture going on in the host (never cancelled here).
 */
export async function awaitCapturePair(
  runId: string,
  conversationId: string,
  until: AbortSignal,
): Promise<CapturePairOutcome | null> {
  const waited = await awaitHostCaptureRun({ runId, conversationId }, until);
  if (waited === null || waited.kind !== "done") return waited;
  const [before, after] = waited.result.shots;
  return {
    kind: "done",
    pair: {
      before: capturedPage(before),
      after: capturedPage(after),
      slotWaitedMs: waited.result.slotWaitedMs,
    },
    caller: waited.caller,
  };
}

function capturedPage(shot: HostCaptureShot): CapturedPage {
  return {
    png: base64Bytes(shot.png),
    url: shot.url,
    httpStatus: shot.httpStatus,
    stillBusy: shot.stillBusy,
    wrongScheme: shot.wrongScheme ?? null,
  };
}

/** Decode base64 with web APIs only (`server/` is portable: no `Buffer`). */
function base64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
