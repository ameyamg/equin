import type { Page } from "playwright";
import { readDocumentColorScheme } from "@plugins/primitives/plugins/dom/plugins/document-scheme/core";
import {
  drawnColorScheme,
  hexColor,
  schemeMismatch,
  trackPageNetwork,
  waitForScreenReady,
} from "@plugins/framework/plugins/tooling/plugins/e2e-harness/plugins/page-ready/core";
import type {
  HostCapturePairBody,
  HostCapturePairResult,
  HostCaptureShot,
} from "../shared/protocol";
import { getSession, inCall, withThrowawayPage } from "./host-session";
import { inDriveSlot } from "./host-drives";

/**
 * `capturePair` — the host half of a before / after capture
 * (`POST /capture-pair`, `shared/protocol.ts`): both URLs captured in the
 * conversation's own session (its agent-origin marks, its write tracking and
 * revert), each in a throwaway page at the same viewport and colour scheme,
 * one after the other under ONE drive slot (two headless pages loaded at once
 * would be two slots' worth of work in one).
 *
 * Each page is captured once it is ready by the harness's rule
 * (`waitForScreenReady`: painted, network idle, no `aria-busy` loader). A page
 * that never painted throws — a flat rectangle is not a "before" — and a page
 * still showing a loader at the deadline is captured anyway, the loader named
 * in its shot so the caller can say so.
 */
export async function capturePair(
  body: HostCapturePairBody,
  setPhase: (phase: string) => void = () => {},
): Promise<HostCapturePairResult> {
  const { conversationId } = body;
  return inCall(conversationId, async () => {
    const session = await getSession(conversationId, body.target);
    setPhase("waiting for a browser slot");
    const { result, waitedMs } = await inDriveSlot(conversationId, async () => {
      setPhase(`capturing the before (${body.urls[0]})`);
      const before = await withThrowawayPage(session, (page) =>
        captureOne(page, body.urls[0], body, "before"),
      );
      setPhase(`capturing the after (${body.urls[1]})`);
      const after = await withThrowawayPage(session, (page) =>
        captureOne(page, body.urls[1], body, "after"),
      );
      return [before, after] as const;
    });
    return { shots: [result[0], result[1]], slotWaitedMs: waitedMs };
  });
}

async function captureOne(
  page: Page,
  url: string,
  body: HostCapturePairBody,
  side: "before" | "after",
): Promise<HostCaptureShot> {
  // Tracked before the first request, or the network-idle wait refuses it.
  trackPageNetwork(page);
  await page.setViewportSize(body.viewport);
  await page.emulateMedia({ colorScheme: body.colorScheme });
  const res = await page.goto(url, { waitUntil: "domcontentloaded" });
  const ready = await waitForScreenReady(page);
  if (ready.kind === "blank") {
    throw new Error(
      `${url} never painted: still one flat colour (${hexColor(ready.color)}) after ${ready.waitedMs}ms — the app did not render, so there is nothing to capture.`,
    );
  }
  // A forced scheme (`?color-scheme=` on the URL) only stamps each scope; an
  // app whose theme has no palette for it still draws its own (Mail is dark
  // only). Read the drawn scheme back: the after (this build) drawing the
  // other scheme refuses the pair — it would be registered under a scheme it
  // does not show (ba-1797679079-lxdouz). The before (main) is only noted: a
  // change giving an app the missing palette must still be shown against it.
  const forced = readDocumentColorScheme(new URL(url).search);
  const mismatch =
    forced === undefined
      ? null
      : schemeMismatch(forced, await drawnColorScheme(page));
  if (mismatch !== null && side === "after") {
    throw new Error(`${url}: ${mismatch}`);
  }
  const png = await page.screenshot();
  return {
    png: png.toString("base64"),
    url: page.url(),
    httpStatus: res?.status() ?? null,
    paintedAfterMs: ready.paintedAfterMs,
    stillBusy: ready.stillBusy,
    ...(mismatch !== null && { wrongScheme: mismatch }),
  };
}
